import Foundation

// Un struct por caso de uso. Reciben protocolos de repositorio y no conocen SwiftUI ni la red.

// MARK: - Sesión

public struct LoginUseCase: Sendable {
    let sessions: any SessionRepository
    public init(sessions: any SessionRepository) { self.sessions = sessions }

    public func callAsFunction(email: String, password: String) async throws -> Session {
        let email = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        var errors: [String] = []
        if email.isEmpty { errors.append("Escribe tu email") }
        if password.isEmpty { errors.append("Escribe tu contraseña") }
        if !errors.isEmpty { throw AppError.validation(errors) }
        return try await sessions.login(email: email, password: password)
    }
}

public struct LogoutUseCase: Sendable {
    let sessions: any SessionRepository
    public init(sessions: any SessionRepository) { self.sessions = sessions }
    public func callAsFunction() async { await sessions.logout() }
}

public struct ObserveSessionUseCase: Sendable {
    let sessions: any SessionRepository
    public init(sessions: any SessionRepository) { self.sessions = sessions }
    public func callAsFunction() -> AsyncStream<Session?> { sessions.sessionUpdates() }
}

public struct ChangePasswordUseCase: Sendable {
    let sessions: any SessionRepository
    public init(sessions: any SessionRepository) { self.sessions = sessions }

    public func callAsFunction(current: String, new: String, confirmation: String) async throws {
        var errors: [String] = []
        if current.isEmpty { errors.append("Escribe tu contraseña actual") }
        if new.count < 8 { errors.append("La nueva contraseña debe tener al menos 8 caracteres") }
        if new.count > 200 { errors.append("La nueva contraseña es demasiado larga") }
        if !new.isEmpty, new == current { errors.append("La nueva contraseña debe ser distinta a la actual") }
        if new != confirmation { errors.append("Las contraseñas nuevas no coinciden") }
        if !errors.isEmpty { throw AppError.validation(errors) }
        try await sessions.changePassword(current: current, new: new)
    }
}

// MARK: - Días y métricas

public struct GetDayUseCase: Sendable {
    let days: any DaysRepository
    public init(days: any DaysRepository) { self.days = days }
    public func callAsFunction(_ date: LocalDate) async throws -> DaySummary { try await days.day(date) }
}

public struct GetMonthUseCase: Sendable {
    let days: any DaysRepository
    public init(days: any DaysRepository) { self.days = days }

    /// Días con datos del mes que contiene `date`, indexados por fecha.
    public func callAsFunction(_ date: LocalDate) async throws -> [LocalDate: DaySummary] {
        let list = try await days.days(from: date.firstOfMonth, to: date.lastOfMonth)
        return Dictionary(list.map { ($0.date, $0) }, uniquingKeysWith: { _, last in last })
    }
}

public struct SaveMetricsUseCase: Sendable {
    let days: any DaysRepository
    public init(days: any DaysRepository) { self.days = days }

    public func callAsFunction(_ metrics: MetricsInput, on date: LocalDate) async throws -> DayMetrics? {
        try metrics.validate()
        return try await days.saveMetrics(metrics, on: date)
    }
}

public struct GetLatestMetricsUseCase: Sendable {
    let days: any DaysRepository
    public init(days: any DaysRepository) { self.days = days }
    public func callAsFunction(onOrBefore date: LocalDate) async throws -> DayMetrics? {
        try await days.latestMetrics(onOrBefore: date)
    }
}

// MARK: - Registros

public struct AddEntryUseCase: Sendable {
    let entries: any EntriesRepository
    public init(entries: any EntriesRepository) { self.entries = entries }

    public func callAsFunction(_ draft: EntryDraft, on date: LocalDate) async throws -> LogEntry {
        try draft.validate()
        return try await entries.add(draft.normalized, on: date)
    }
}

public struct UpdateEntryUseCase: Sendable {
    let entries: any EntriesRepository
    public init(entries: any EntriesRepository) { self.entries = entries }

    public func callAsFunction(id: Int, _ draft: EntryDraft) async throws -> LogEntry {
        try draft.validate()
        return try await entries.update(id: id, with: draft.normalized)
    }
}

public struct DeleteEntryUseCase: Sendable {
    let entries: any EntriesRepository
    public init(entries: any EntriesRepository) { self.entries = entries }
    public func callAsFunction(_ id: Int) async throws { try await entries.delete(id: id) }
}

public struct AddEntriesFromTextUseCase: Sendable {
    let entries: any EntriesRepository
    public init(entries: any EntriesRepository) { self.entries = entries }

    public func callAsFunction(_ text: String, on date: LocalDate) async throws -> [LogEntry] {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { throw AppError.validation(["Di o escribe qué comiste"]) }
        if text.count > 500 { throw AppError.validation(["El texto es demasiado largo"]) }
        return try await entries.addFromText(text, on: date)
    }
}

// MARK: - Catálogo

public struct SearchCatalogUseCase: Sendable {
    let catalog: any CatalogRepository
    public init(catalog: any CatalogRepository) { self.catalog = catalog }

    public func callAsFunction(_ query: String) async throws -> [CatalogItem] {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return [] }
        return try await catalog.search(query)
    }
}

/// Cálculo local de la vista previa: valor × cantidad ÷ porción base, redondeado a 1 decimal como el servidor.
public struct PreviewEntryTotalsUseCase: Sendable {
    public init() {}

    public func callAsFunction(_ draft: EntryDraft) -> Nutrients? {
        guard draft.servingAmount > 0, draft.quantity > 0 else { return nil }
        let factor = draft.quantity / draft.servingAmount
        let base = draft.normalized.perServing
        return Nutrients(calories: round1(base.calories * factor),
                         protein: round1(base.protein * factor),
                         carbs: round1(base.carbs * factor),
                         fat: round1(base.fat * factor))
    }
}

func round1(_ value: Double) -> Double { (value * 10).rounded() / 10 }
