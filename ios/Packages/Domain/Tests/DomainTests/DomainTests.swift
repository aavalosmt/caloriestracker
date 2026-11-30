import Testing
@testable import Domain

@Suite struct LocalDateTests {
    @Test func parsesAndFormats() {
        let date = LocalDate("2026-11-29")
        #expect(date == LocalDate(year: 2026, month: 11, day: 29))
        #expect(date?.description == "2026-11-29")
    }

    @Test func rejectsInvalidDates() {
        #expect(LocalDate("2026-02-30") == nil)
        #expect(LocalDate("2026-2-3") == nil)
        #expect(LocalDate("hola") == nil)
        #expect(LocalDate("2024-02-29") != nil)
    }

    @Test func arithmeticCrossesMonthsAndYears() {
        let date = LocalDate(year: 2026, month: 12, day: 31)
        #expect(date.adding(days: 1) == LocalDate(year: 2027, month: 1, day: 1))
        #expect(LocalDate(year: 2026, month: 3, day: 1).adding(days: -1) == LocalDate(year: 2026, month: 2, day: 28))
        #expect(LocalDate(year: 2026, month: 1, day: 31).adding(months: 1).month == 2)
        #expect(LocalDate(year: 2026, month: 11, day: 29).lastOfMonth.day == 30)
    }

    @Test func isoWeekday() {
        #expect(LocalDate(year: 2026, month: 11, day: 29).isoWeekday == 7) // domingo
        #expect(LocalDate(year: 2026, month: 11, day: 30).isoWeekday == 1) // lunes
    }
}

@Suite struct PreviewTests {
    let preview = PreviewEntryTotalsUseCase()

    @Test func scalesByQuantityOverServing() {
        let rice = EntryDraft(description: "Arroz", kind: .ingest, servingAmount: 100, servingUnit: .grams,
                              perServing: Nutrients(calories: 130, protein: 2.7, carbs: 28, fat: 0.3), quantity: 120)
        #expect(preview(rice) == Nutrients(calories: 156, protein: 3.2, carbs: 33.6, fat: 0.4))
    }

    @Test func exerciseHasNoMacros() {
        let run = EntryDraft(description: "Correr", kind: .exercise, servingAmount: 30, servingUnit: .minutes,
                             perServing: Nutrients(calories: 300, protein: 5), quantity: 45)
        #expect(preview(run) == Nutrients(calories: 450))
    }

    @Test func invalidQuantityHasNoPreview() {
        let draft = EntryDraft(description: "x", kind: .ingest, servingAmount: 100, servingUnit: .grams,
                               perServing: Nutrients(calories: 1), quantity: 0)
        #expect(preview(draft) == nil)
    }
}

// MARK: - Casos de uso con repositorios falsos en memoria

final class FakeEntries: EntriesRepository, @unchecked Sendable {
    var added: [EntryDraft] = []
    var texts: [String] = []

    func addFromText(_ text: String, on date: LocalDate) async throws -> [LogEntry] {
        texts.append(text)
        return []
    }

    func add(_ draft: EntryDraft, on date: LocalDate) async throws -> LogEntry {
        added.append(draft)
        return LogEntry(id: 1, date: date, description: draft.description, kind: draft.kind,
                        serving: Serving(amount: draft.servingAmount, unit: draft.servingUnit, perServing: draft.perServing),
                        quantity: draft.quantity, total: .zero)
    }
    func update(id: Int, with draft: EntryDraft) async throws -> LogEntry { try await add(draft, on: LocalDate(year: 2026, month: 1, day: 1)) }
    func delete(id: Int) async throws {}
}

@Suite struct UseCaseTests {
    @Test func addEntryRejectsZeroQuantityWithoutCallingRepository() async {
        let repo = FakeEntries()
        let add = AddEntryUseCase(entries: repo)
        let draft = EntryDraft(description: "Arroz", kind: .ingest, servingAmount: 100, servingUnit: .grams,
                               perServing: Nutrients(calories: 130), quantity: 0)
        await #expect(throws: AppError.validation(["La cantidad debe ser mayor que 0"])) {
            try await add(draft, on: LocalDate(year: 2026, month: 11, day: 29))
        }
        #expect(repo.added.isEmpty)
    }

    @Test func addFromTextValidatesAndTrims() async throws {
        let repo = FakeEntries()
        let useCase = AddEntriesFromTextUseCase(entries: repo)
        let date = LocalDate(year: 2026, month: 11, day: 29)
        await #expect(throws: AppError.validation(["Di o escribe qué comiste"])) { try await useCase("   ", on: date) }
        await #expect(throws: AppError.validation(["El texto es demasiado largo"])) {
            try await useCase(String(repeating: "a", count: 501), on: date)
        }
        #expect(repo.texts.isEmpty)
        _ = try await useCase("  120 g de arroz ", on: date)
        #expect(repo.texts == ["120 g de arroz"])
    }

    @Test func addEntryTrimsAndStripsExerciseMacros() async throws {
        let repo = FakeEntries()
        let add = AddEntryUseCase(entries: repo)
        let draft = EntryDraft(description: "  Correr ", kind: .exercise, servingAmount: 30, servingUnit: .minutes,
                               perServing: Nutrients(calories: 300, protein: 4), quantity: 30)
        _ = try await add(draft, on: LocalDate(year: 2026, month: 11, day: 29))
        #expect(repo.added.first?.description == "Correr")
        #expect(repo.added.first?.perServing.protein == 0)
    }

    @Test func changePasswordChecksConfirmation() async {
        struct NoSessions: SessionRepository {
            func login(email: String, password: String) async throws -> Session { fatalError() }
            func logout() async {}
            func changePassword(current: String, new: String) async throws { Issue.record("no debería llamarse") }
            func sessionUpdates() -> AsyncStream<Session?> { AsyncStream { $0.finish() } }
        }
        let change = ChangePasswordUseCase(sessions: NoSessions())
        await #expect(throws: AppError.validation(["Las contraseñas nuevas no coinciden"])) {
            try await change(current: "actual123", new: "nueva12345", confirmation: "otra12345")
        }
    }
}
