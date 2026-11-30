import Foundation
import Testing
@testable import Presentation
import Domain

// MARK: - Repositorios falsos

let nov29 = LocalDate(year: 2026, month: 11, day: 29)

func sampleEntry(id: Int = 1, quantity: Double = 120) -> LogEntry {
    LogEntry(id: id, date: nov29, description: "Arroz", kind: .ingest,
             serving: Serving(amount: 100, unit: .grams, perServing: Nutrients(calories: 130, protein: 2.7, carbs: 28, fat: 0.3)),
             quantity: quantity, total: Nutrients(calories: 156, protein: 3.2, carbs: 33.6, fat: 0.4))
}

func sampleDay(_ entries: [LogEntry] = [sampleEntry()]) -> DaySummary {
    DaySummary(date: nov29, metrics: nil, entries: entries,
               totals: DayTotals(ingest: 156, exercise: 0, net: 156, protein: 3.2, carbs: 33.6, fat: 0.4),
               requirement: 2000, balance: Balance(value: 1844, status: .deficit))
}

struct FakeDays: DaysRepository {
    var result: Result<DaySummary, AppError> = .success(sampleDay())
    func day(_ date: LocalDate) async throws -> DaySummary { try result.get() }
    func days(from: LocalDate, to: LocalDate) async throws -> [DaySummary] { [try result.get()] }
    func saveMetrics(_ metrics: MetricsInput, on date: LocalDate) async throws -> DayMetrics? { DayMetrics(estimatedRequirement: 2448) }
    func latestMetrics(onOrBefore date: LocalDate) async throws -> DayMetrics? { DayMetrics(weight: 80) }
}

final class FakeEntries: EntriesRepository, @unchecked Sendable {
    var deleted: [Int] = []
    var added: [EntryDraft] = []
    func add(_ draft: EntryDraft, on date: LocalDate) async throws -> LogEntry { added.append(draft); return sampleEntry(quantity: draft.quantity) }
    func update(id: Int, with draft: EntryDraft) async throws -> LogEntry { sampleEntry(id: id, quantity: draft.quantity) }
    func delete(id: Int) async throws { deleted.append(id) }
    var textResult: Result<[LogEntry], AppError> = .success([sampleEntry()])
    var texts: [String] = []
    func addFromText(_ text: String, on date: LocalDate) async throws -> [LogEntry] { texts.append(text); return try textResult.get() }
}

struct FakeSpeech: SpeechTranscriber {
    var granted = true
    func requestAuthorization() async -> Bool { granted }
    func transcribe(locale: String) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            continuation.yield("120g")
            continuation.yield("120g de arroz")
            continuation.finish()
        }
    }
}

struct FakeCatalog: CatalogRepository {
    func search(_ query: String) async throws -> [CatalogItem] {
        [CatalogItem(id: 7, name: "Arroz blanco", kind: .ingest,
                     serving: Serving(amount: 100, unit: .grams, perServing: Nutrients(calories: 130, protein: 2.7, carbs: 28, fat: 0.3)))]
    }
}

/// Ejecuta los efectos `.run` y regresa los intents que producen.
func runEffects<I: Sendable, E: Sendable>(_ effects: [Effect<I, E>]) async -> [I] {
    var intents: [I] = []
    for case .task(_, let work) in effects {
        if let next = await work() { intents.append(next) }
    }
    return intents
}

// MARK: - Hoy

@Suite struct DayReducerTests {
    let reducer = DayReducer(getDay: GetDayUseCase(days: FakeDays()), deleteEntry: DeleteEntryUseCase(entries: FakeEntries()))

    @Test func appearedLoadsTheDay() async {
        var state = DayState(date: nov29, today: nov29)
        let effects = reducer.reduce(&state, .appeared)
        #expect(state.isLoading)

        let intents = await runEffects(effects)
        guard case .dayLoaded(nov29, .success(let day)) = intents.first else {
            Issue.record("se esperaba dayLoaded(.success)")
            return
        }
        _ = reducer.reduce(&state, .dayLoaded(nov29, .success(day)))
        #expect(!state.isLoading)
        #expect(state.day?.entries.count == 1)
    }

    @Test func deleteIsOptimisticAndCallsTheUseCase() async {
        let entries = FakeEntries()
        let reducer = DayReducer(getDay: GetDayUseCase(days: FakeDays()), deleteEntry: DeleteEntryUseCase(entries: entries))
        var state = DayState(date: nov29, today: nov29)
        state.day = sampleDay([sampleEntry(id: 1), sampleEntry(id: 2)])

        let effects = reducer.reduce(&state, .deleteTapped(1))

        #expect(state.day?.entries.map(\.id) == [2])
        #expect(effects.count == 1)
        _ = await runEffects(effects)
        #expect(entries.deleted == [1])
    }

    @Test func staleResponsesAreIgnored() {
        var state = DayState(date: nov29, today: nov29)
        _ = reducer.reduce(&state, .previousDay)
        #expect(state.date == nov29.adding(days: -1))
        _ = reducer.reduce(&state, .dayLoaded(nov29, .success(sampleDay())))
        #expect(state.day == nil)
    }

    @Test func unauthorizedDoesNotShowAnError() {
        var state = DayState(date: nov29, today: nov29)
        _ = reducer.reduce(&state, .dayLoaded(nov29, .failure(.unauthorized)))
        #expect(state.errorMessage == nil) // RootView vuelve a Login
        _ = reducer.reduce(&state, .dayLoaded(nov29, .failure(.offline)))
        #expect(state.errorMessage == AppError.offline.userMessage)
    }
}

// MARK: - Registro

@Suite struct EntryFormReducerTests {
    let entries = FakeEntries()
    var reducer: EntryFormReducer {
        EntryFormReducer(search: SearchCatalogUseCase(catalog: FakeCatalog()), preview: PreviewEntryTotalsUseCase(),
                         add: AddEntryUseCase(entries: entries), update: UpdateEntryUseCase(entries: entries),
                         debounce: .zero)
    }

    @Test func pickingASuggestionPrefillsAndFocusesQuantity() {
        var state = EntryFormState(mode: .create(nov29))
        let item = CatalogItem(id: 7, name: "Arroz blanco", kind: .ingest,
                               serving: Serving(amount: 100, unit: .grams, perServing: Nutrients(calories: 130, protein: 2.7, carbs: 28, fat: 0.3)))
        let effects = reducer.reduce(&state, .suggestionPicked(item))

        #expect(state.description == "Arroz blanco")
        #expect(state[.quantity] == "100")
        #expect(state[.calories] == "130")
        #expect(state.preview?.calories == 130)
        #expect(effects.contains { if case .emit(.focusQuantity) = $0 { true } else { false } })

        // Al perder el foco el TextField reenvía el mismo texto: no debe volver a buscar.
        #expect(reducer.reduce(&state, .descriptionChanged("Arroz blanco")).isEmpty)
        #expect(state.catalogItemId == 7)
    }

    @Test func changingQuantityUpdatesPreview() {
        var state = EntryFormState(mode: .edit(sampleEntry()))
        _ = reducer.reduce(&state, .fieldChanged(.quantity, "150"))
        #expect(state.preview?.calories == 195)
        _ = reducer.reduce(&state, .fieldChanged(.quantity, "1,5"))
        #expect(state.draft.quantity == 1.5)
    }

    @Test func typingSearchesWithACancellableEffect() async {
        var state = EntryFormState(mode: .create(nov29))
        let effects = reducer.reduce(&state, .descriptionChanged("arr"))
        guard case .task(let id, _) = effects.first else { Issue.record("se esperaba un efecto"); return }
        #expect(id == "search")

        let intents = await runEffects(effects)
        guard case .suggestionsLoaded(.success(let items)) = intents.first else { Issue.record("sin sugerencias"); return }
        #expect(items.first?.id == 7)

        let cleared = reducer.reduce(&state, .descriptionChanged("a"))
        #expect(state.suggestions.isEmpty)
        #expect(cleared.contains { if case .cancel("search") = $0 { true } else { false } })
    }

    @Test func saveValidatesLocally() {
        var state = EntryFormState(mode: .create(nov29))
        let effects = reducer.reduce(&state, .saveTapped)
        #expect(effects.isEmpty)
        #expect(state.errors.contains("La descripción es requerida"))
        #expect(!state.isSaving)
    }

    @Test func editSendsOnlyTheNewQuantity() async {
        var state = EntryFormState(mode: .edit(sampleEntry()))
        _ = reducer.reduce(&state, .fieldChanged(.quantity, "150"))
        let effects = reducer.reduce(&state, .saveTapped)
        #expect(state.isSaving)
        let intents = await runEffects(effects)
        guard case .saved(.success(let entry)) = intents.first else { Issue.record("no se guardó"); return }
        #expect(entry.quantity == 150)
        #expect(entry.serving.amount == 100)
    }
}

// MARK: - Login, Cuenta, Métricas, Calendario

struct FakeSessions: SessionRepository {
    var loginResult: Result<Session, AppError> = .success(Session(email: "yo@example.com", expiresAt: .distantFuture))
    func login(email: String, password: String) async throws -> Session { try loginResult.get() }
    func logout() async {}
    func changePassword(current: String, new: String) async throws {}
    func sessionUpdates() -> AsyncStream<Session?> {
        AsyncStream { $0.yield(nil); $0.yield(Session(email: "yo@example.com", expiresAt: .distantFuture)); $0.finish() }
    }
}

@Suite struct OtherReducerTests {
    @Test func loginShowsInvalidCredentials() async {
        let reducer = LoginReducer(login: LoginUseCase(sessions: FakeSessions(loginResult: .failure(.invalidCredentials("Email o contraseña incorrectos")))))
        var state = LoginState()
        _ = reducer.reduce(&state, .emailChanged("yo@example.com"))
        _ = reducer.reduce(&state, .passwordChanged("secreto123"))
        let intents = await runEffects(reducer.reduce(&state, .submitTapped))
        #expect(state.isSubmitting)
        for intent in intents { _ = reducer.reduce(&state, intent) }
        #expect(!state.isSubmitting)
        #expect(state.errorMessage == "Email o contraseña incorrectos")
    }

    @Test func accountClearsFieldsAfterChangingPassword() async {
        let reducer = AccountReducer(changePassword: ChangePasswordUseCase(sessions: FakeSessions()), logout: LogoutUseCase(sessions: FakeSessions()))
        var state = AccountState(email: "yo@example.com")
        _ = reducer.reduce(&state, .passwordFieldChanged(.current, "actual1234"))
        _ = reducer.reduce(&state, .passwordFieldChanged(.new, "nueva12345"))
        _ = reducer.reduce(&state, .passwordFieldChanged(.confirmation, "nueva12345"))
        let intents = await runEffects(reducer.reduce(&state, .changePasswordTapped))
        for intent in intents { _ = reducer.reduce(&state, intent) }
        #expect(state.currentPassword.isEmpty)
        #expect(state.successMessage != nil)
    }

    @Test func metricsPrefillWithLatestWhenDayHasNone() async {
        let days = FakeDays()
        let reducer = MetricsReducer(getLatest: GetLatestMetricsUseCase(days: days), save: SaveMetricsUseCase(days: days))
        var state = MetricsState(date: nov29, current: nil)
        let intents = await runEffects(reducer.reduce(&state, .appeared))
        for intent in intents { _ = reducer.reduce(&state, intent) }
        #expect(state.weight == "80")
    }

    @Test func calendarMonthStartsOnMonday() {
        let state = CalendarState(today: nov29)
        // Noviembre de 2026 empieza en domingo: seis huecos antes del día 1.
        #expect(state.cells.prefix(6).allSatisfy { $0 == nil })
        #expect(state.cells[6] == LocalDate(year: 2026, month: 11, day: 1))
        #expect(state.cells.compactMap { $0 }.count == 30)
    }
}

// MARK: - Store

@MainActor @Suite struct StoreTests {
    @Test func rootFollowsTheSessionStream() async throws {
        let store = Store(initial: RootState(), reducer: RootReducer(observeSession: ObserveSessionUseCase(sessions: FakeSessions())))
        store.send(.appeared)
        try await waitUntil { store.state.phase == .signedIn(Session(email: "yo@example.com", expiresAt: .distantFuture)) }
    }

    @Test func eventsReachEverySubscriber() async throws {
        let store = Store(initial: DayState(date: nov29, today: nov29),
                          reducer: DayReducer(getDay: GetDayUseCase(days: FakeDays()), deleteEntry: DeleteEntryUseCase(entries: FakeEntries())))
        var events = store.events().makeAsyncIterator()
        store.send(.entryDeleted(.success(())))
        #expect(await events.next() == .toast("Registro eliminado"))
        try await waitUntil { store.state.day != nil } // el efecto de recarga corrió y regresó como intent
    }

    func waitUntil(timeout: Duration = .seconds(2), _ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now + timeout
        while !condition() {
            if ContinuousClock.now > deadline { Issue.record("tiempo agotado"); return }
            try await Task.sleep(for: .milliseconds(10))
        }
    }
}

@Suite struct PasteJSONTests {
    let reducer = EntryFormReducer(search: SearchCatalogUseCase(catalog: FakeCatalog()), preview: PreviewEntryTotalsUseCase(),
                                   add: AddEntryUseCase(entries: FakeEntries()), update: UpdateEntryUseCase(entries: FakeEntries()))

    @Test func pastedJSONFillsTheFormAndFocusesQuantity() {
        var state = EntryFormState(mode: .create(nov29))
        let effects = reducer.reduce(&state, .jsonPasted(#"{"nombre": "Pechuga de pollo", "gramos": 150, "calorias": 250, "proteina": 40, "carbohidratos": 0, "grasa": 8}"#))

        #expect(state.description == "Pechuga de pollo")
        #expect(state[.servingAmount] == "150")
        #expect(state[.quantity] == "150")
        #expect(state[.calories] == "250")
        #expect(state[.protein] == "40")
        #expect(state.unit == .grams)
        #expect(state.preview?.calories == 250)
        #expect(effects.contains { if case .emit(.focusQuantity) = $0 { true } else { false } })
    }

    @Test func invalidJSONShowsAnErrorAndKeepsTheForm() {
        var state = EntryFormState(mode: .create(nov29))
        _ = reducer.reduce(&state, .descriptionChanged("Arroz"))
        _ = reducer.reduce(&state, .jsonPasted("no es json"))
        #expect(state.description == "Arroz")
        #expect(state.errors == ["JSON inválido: no se encontró un objeto { … }."])
    }
}

// MARK: - Registro por voz

@Suite struct VoiceEntryReducerTests {
    func makeReducer(entries: FakeEntries = FakeEntries(), speech: FakeSpeech = FakeSpeech()) -> VoiceEntryReducer {
        VoiceEntryReducer(addFromText: AddEntriesFromTextUseCase(entries: entries), speech: speech)
    }

    @Test func micTapRequestsPermissionThenListens() async {
        let reducer = makeReducer()
        var state = VoiceEntryState(date: nov29)

        let effects = reducer.reduce(&state, .micTapped)
        #expect(effects.count == 1)
        let intents = await runEffects(effects)
        guard case .permissionResolved(true) = intents.first else {
            Issue.record("se esperaba permissionResolved(true)")
            return
        }

        let listen = reducer.reduce(&state, .permissionResolved(true))
        #expect(state.isListening)
        guard case .stream(let id, let make) = listen.first else {
            Issue.record("se esperaba un efecto observe")
            return
        }
        #expect(id == "speech")

        var received: [VoiceEntryIntent] = []
        for await intent in make() { received.append(intent) }
        for intent in received { _ = reducer.reduce(&state, intent) }
        #expect(state.transcript == "120g de arroz")
        #expect(!state.isListening) // el stream terminó con listeningEnded
    }

    @Test func deniedPermissionShowsMessageAndDoesNotListen() {
        let reducer = makeReducer()
        var state = VoiceEntryState(date: nov29)
        let effects = reducer.reduce(&state, .permissionResolved(false))
        #expect(state.permissionDenied)
        #expect(!state.isListening)
        #expect(state.errors == ["Activa el micrófono y el reconocimiento de voz en Ajustes"])
        #expect(effects.isEmpty)
    }

    @Test func tappingMicWhileListeningStopsAndSends() async {
        let entries = FakeEntries()
        let reducer = makeReducer(entries: entries)
        var state = VoiceEntryState(date: nov29)
        state.isListening = true
        state.transcript = "120g de arroz"

        let effects = reducer.reduce(&state, .micTapped)

        #expect(!state.isListening)
        #expect(state.isSending)
        guard case .cancel("speech") = effects.first else {
            Issue.record("se esperaba cancel(speech)")
            return
        }
        let intents = await runEffects(effects)
        #expect(entries.texts == ["120g de arroz"])
        guard case .sent(.success(let list)) = intents.first else {
            Issue.record("se esperaba sent(.success)")
            return
        }
        #expect(list.count == 1)
    }

    @Test func successEmitsSummary() {
        let reducer = makeReducer()
        var state = VoiceEntryState(date: nov29)
        state.isSending = true
        let one = reducer.reduce(&state, .sent(.success([sampleEntry()])))
        #expect(!state.isSending)
        guard case .emit(.saved(let message)) = one.first else {
            Issue.record("se esperaba saved")
            return
        }
        #expect(message == "Registrado: Arroz 120 g · 156 kcal")

        let many = reducer.reduce(&state, .sent(.success([sampleEntry(id: 1), sampleEntry(id: 2)])))
        guard case .emit(.saved(let manyMessage)) = many.first else {
            Issue.record("se esperaba saved")
            return
        }
        #expect(manyMessage == "Registrados 2 alimentos · 312 kcal")
    }

    @Test func failureKeepsTranscriptAndShowsErrors() {
        let reducer = makeReducer()
        var state = VoiceEntryState(date: nov29)
        state.isSending = true
        state.transcript = "algo raro"
        let effects = reducer.reduce(&state, .sent(.failure(.validation(["No se reconoció ningún alimento en el texto"]))))
        #expect(effects.isEmpty)
        #expect(!state.isSending)
        #expect(state.transcript == "algo raro")
        #expect(state.errors == ["No se reconoció ningún alimento en el texto"])

        _ = reducer.reduce(&state, .sent(.failure(.server("El agente nutricional no está configurado"))))
        #expect(state.errors == ["El agente nutricional no está configurado"])
    }

    @Test func sendWithEmptyTranscriptDoesNothing() {
        let reducer = makeReducer()
        var state = VoiceEntryState(date: nov29)
        state.transcript = "   "
        #expect(reducer.reduce(&state, .sendTapped).isEmpty)
        #expect(!state.isSending)
    }

    @Test func streamEndingByItselfAutoSends() async {
        let entries = FakeEntries()
        let reducer = makeReducer(entries: entries)
        var state = VoiceEntryState(date: nov29)
        state.isListening = true
        state.transcript = "120 g de arroz"

        let effects = reducer.reduce(&state, .listeningEnded(nil))

        #expect(!state.isListening)
        #expect(state.isSending)
        _ = await runEffects(effects)
        #expect(entries.texts == ["120 g de arroz"])
    }

    @Test func stopThenListeningEndedSendsOnlyOnce() async {
        let reducer = makeReducer()
        var state = VoiceEntryState(date: nov29)
        state.isListening = true
        state.transcript = "120 g de arroz"

        let first = reducer.reduce(&state, .micTapped)
        let second = reducer.reduce(&state, .listeningEnded(nil))

        #expect(first.contains { if case .task = $0 { true } else { false } })
        #expect(second.isEmpty)
    }

    @Test func listeningEndedWithErrorDoesNotSend() {
        let reducer = makeReducer()
        var state = VoiceEntryState(date: nov29)
        state.isListening = true
        state.transcript = "120 g"

        let effects = reducer.reduce(&state, .listeningEnded("No se pudo escuchar"))

        #expect(effects.isEmpty)
        #expect(!state.isListening && !state.isSending)
        #expect(state.errors == ["No se pudo escuchar"])
    }
}
