#if DEBUG
import Foundation
import Domain
import Presentation

/// Datos en memoria para probar la UI sin servidor: lanza la app con el argumento `-demo`.
/// Solo existe en Debug.
enum DemoData {
    static func dependencies() -> AppDependencies {
        let store = DemoStore()
        return AppDependencies(sessions: store, days: store, entries: store, catalog: store, speech: DemoSpeech())
    }
}

/// Dictado falso: va "escribiendo" una frase y termina.
private struct DemoSpeech: SpeechTranscriber {
    func requestAuthorization() async -> Bool { true }
    func transcribe(locale: String) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                for partial in ["120", "120 g", "120 g de arroz", "120 g de arroz blanco"] {
                    try? await Task.sleep(for: .milliseconds(500))
                    if Task.isCancelled { break }
                    continuation.yield(partial)
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}

private actor DemoStore: SessionRepository, DaysRepository, EntriesRepository, CatalogRepository {
    private var session: Session? = Session(email: "demo@example.com", expiresAt: .distantFuture)
    private var observers: [UUID: AsyncStream<Session?>.Continuation] = [:]
    private var entries: [LogEntry] = []
    private var metrics: [LocalDate: DayMetrics] = [:]
    private var nextId = 100

    private let catalog: [CatalogItem] = [
        item(1, "Arroz blanco cocido", 100, .grams, 130, 2.7, 28, 0.3),
        item(2, "Pechuga de pollo", 100, .grams, 165, 31, 0, 3.6),
        item(3, "Huevo", 1, .piece, 72, 6.3, 0.4, 4.8),
        item(4, "Tortilla de maíz", 1, .piece, 52, 1.4, 10.7, 0.7),
        item(5, "Leche entera", 250, .milliliters, 150, 8, 12, 8),
        CatalogItem(id: 6, name: "Correr", kind: .exercise,
                    serving: Serving(amount: 30, unit: .minutes, perServing: Nutrients(calories: 300)))
    ]

    init() {
        let today = LocalDate.today()
        let seed: [(Int, Double, Int)] = [(1, 120, 0), (2, 150, 0), (4, 3, 0), (3, 2, 0), (6, 30, 0), (1, 100, -1), (2, 200, -1), (5, 250, -2)]
        for (catalogId, quantity, offset) in seed {
            let item = catalog.first { $0.id == catalogId }!
            var draft = EntryDraft.from(item)
            draft.quantity = quantity
            entries.append(Self.entry(id: nextId, date: today.adding(days: offset), draft: draft, catalogItemId: catalogId))
            nextId += 1
        }
        for offset in -20...0 {
            metrics[today.adding(days: offset)] = DayMetrics(weight: 80, height: 175, age: 34, sex: .male,
                                                             activityLevel: 1.375, estimatedRequirement: 2448)
        }
    }

    // MARK: Sesión

    func login(email: String, password: String) async throws -> Session {
        let session = Session(email: email, expiresAt: .distantFuture)
        self.session = session
        observers.values.forEach { $0.yield(session) }
        return session
    }

    func logout() async {
        session = nil
        observers.values.forEach { $0.yield(nil) }
    }

    func changePassword(current: String, new: String) async throws {}

    nonisolated func sessionUpdates() -> AsyncStream<Session?> {
        let (stream, continuation) = AsyncStream.makeStream(of: Session?.self)
        Task { await self.subscribe(continuation) }
        return stream
    }

    private func subscribe(_ continuation: AsyncStream<Session?>.Continuation) {
        observers[UUID()] = continuation
        continuation.yield(session)
    }

    // MARK: Días

    func day(_ date: LocalDate) async throws -> DaySummary {
        try await Task.sleep(for: .milliseconds(250))
        return summary(date)
    }

    func days(from: LocalDate, to: LocalDate) async throws -> [DaySummary] {
        var result: [DaySummary] = []
        var date = from
        while date <= to {
            if entries.contains(where: { $0.date == date }) || metrics[date] != nil { result.append(summary(date)) }
            date = date.adding(days: 1)
        }
        return result
    }

    func saveMetrics(_ input: MetricsInput, on date: LocalDate) async throws -> DayMetrics? {
        var value = DayMetrics(weight: input.weight, height: input.height, age: input.age, sex: input.sex,
                               activityLevel: input.activityLevel)
        if let w = input.weight, let h = input.height, let a = input.age, let s = input.sex, let level = input.activityLevel {
            let bmr = 10 * w + 6.25 * h - 5 * Double(a) + (s == .male ? 5 : -161)
            value.estimatedRequirement = (bmr * level).rounded()
        }
        metrics[date] = value
        return value
    }

    func latestMetrics(onOrBefore date: LocalDate) async throws -> DayMetrics? {
        metrics.filter { $0.key <= date }.max { $0.key < $1.key }?.value
    }

    // MARK: Registros

    func add(_ draft: EntryDraft, on date: LocalDate) async throws -> LogEntry {
        let entry = Self.entry(id: nextId, date: date, draft: draft, catalogItemId: nil)
        nextId += 1
        entries.append(entry)
        return entry
    }

    func update(id: Int, with draft: EntryDraft) async throws -> LogEntry {
        guard let index = entries.firstIndex(where: { $0.id == id }) else { throw AppError.notFound }
        let entry = Self.entry(id: id, date: entries[index].date, draft: draft, catalogItemId: entries[index].catalogItemId)
        entries[index] = entry
        return entry
    }

    func delete(id: Int) async throws {
        entries.removeAll { $0.id == id }
    }

    /// Parser mínimo para la demo: "120 g de arroz blanco y 2 huevos". El servidor real usa un agente.
    func addFromText(_ text: String, on date: LocalDate) async throws -> [LogEntry] {
        try await Task.sleep(for: .milliseconds(600))
        let pattern = /^\s*(\d+(?:[.,]\d+)?)\s*(gramos|gr|g|ml|piezas?)?\s*(?:de\s+)?(.+?)\s*$/
        var drafts: [EntryDraft] = []
        for part in text.components(separatedBy: CharacterSet(charactersIn: ",")).flatMap({ $0.components(separatedBy: " y ") }) {
            guard let match = part.wholeMatch(of: pattern),
                  let amount = Double(match.1.replacingOccurrences(of: ",", with: ".")),
                  let food = catalog.first(where: { $0.kind == .ingest && (String(match.3).localizedStandardContains($0.name) || $0.name.localizedStandardContains(String(match.3))) })
            else { continue }
            var draft = EntryDraft.from(food)
            draft.quantity = amount
            drafts.append(draft)
        }
        guard !drafts.isEmpty else { throw AppError.validation(["No se reconoció ningún alimento en el texto"]) }
        var created: [LogEntry] = []
        for draft in drafts { created.append(try await add(draft, on: date)) }
        return created
    }

    func search(_ query: String) async throws -> [CatalogItem] {
        catalog.filter { $0.name.localizedStandardContains(query) }
    }

    // MARK: Cálculos (los mismos que hace el servidor)

    private func summary(_ date: LocalDate) -> DaySummary {
        let list = entries.filter { $0.date == date }
        let ingest = list.filter { $0.kind == .ingest }
        let totalIngest = ingest.reduce(0) { $0 + $1.total.calories }
        let totalExercise = list.filter { $0.kind == .exercise }.reduce(0) { $0 + $1.total.calories }
        let net = totalIngest - totalExercise
        let requirement = metrics[date]?.estimatedRequirement ?? 0
        let difference = net - requirement
        let balance = requirement == 0 ? Balance(value: 0, status: .unknown)
            : Balance(value: abs(difference), status: difference < 0 ? .deficit : difference > 0 ? .surplus : .neutral)
        return DaySummary(
            date: date, metrics: metrics[date], entries: list,
            totals: DayTotals(ingest: totalIngest, exercise: totalExercise, net: net,
                              protein: ingest.reduce(0) { $0 + $1.total.protein },
                              carbs: ingest.reduce(0) { $0 + $1.total.carbs },
                              fat: ingest.reduce(0) { $0 + $1.total.fat }),
            requirement: requirement, balance: balance)
    }

    private static func entry(id: Int, date: LocalDate, draft: EntryDraft, catalogItemId: Int?) -> LogEntry {
        LogEntry(id: id, date: date, description: draft.description, kind: draft.kind,
                 serving: Serving(amount: draft.servingAmount, unit: draft.servingUnit, perServing: draft.perServing),
                 quantity: draft.quantity, total: PreviewEntryTotalsUseCase()(draft) ?? .zero, catalogItemId: catalogItemId)
    }
}

private func item(_ id: Int, _ name: String, _ amount: Double, _ unit: ServingUnit,
                  _ kcal: Double, _ protein: Double, _ carbs: Double, _ fat: Double) -> CatalogItem {
    CatalogItem(id: id, name: name, kind: .ingest,
                serving: Serving(amount: amount, unit: unit, perServing: Nutrients(calories: kcal, protein: protein, carbs: carbs, fat: fat)))
}
#endif
