import Foundation
import Domain

public struct HTTPSessionRepository: SessionRepository {
    private let api: APIClient
    private let store: SessionStore

    public init(api: APIClient, store: SessionStore) {
        self.api = api
        self.store = store
    }

    public func login(email: String, password: String) async throws -> Session {
        let response: AuthResponseDTO = try await api.request(
            .send(.post, "auth/login", body: CredentialsDTO(email: email, password: password), authenticated: false)
        )
        let stored = response.toStored()
        await store.store(stored)
        return stored.session
    }

    public func logout() async {
        await store.clear()
    }

    /// La API invalida los tokens anteriores y regresa uno nuevo: se guarda para no cerrar la sesión.
    public func changePassword(current: String, new: String) async throws {
        let response: AuthResponseDTO = try await api.request(
            .send(.put, "auth/password", body: PasswordChangeDTO(currentPassword: current, newPassword: new))
        )
        await store.store(response.toStored())
    }

    public func sessionUpdates() -> AsyncStream<Session?> {
        store.updates()
    }
}

public struct HTTPDaysRepository: DaysRepository {
    private let api: APIClient
    public init(api: APIClient) { self.api = api }

    public func day(_ date: LocalDate) async throws -> DaySummary {
        let dto: DayDTO = try await api.request(.get("days/\(date)"))
        return try dto.toDomain()
    }

    public func days(from: LocalDate, to: LocalDate) async throws -> [DaySummary] {
        let dtos: [DayDTO] = try await api.request(.get("days", query: [
            URLQueryItem(name: "from", value: from.description),
            URLQueryItem(name: "to", value: to.description)
        ]))
        return try dtos.map { try $0.toDomain() }
    }

    public func saveMetrics(_ metrics: MetricsInput, on date: LocalDate) async throws -> DayMetrics? {
        let dto: MetricsDTO? = try await api.request(.send(.put, "days/\(date)/metrics", body: MetricsBodyDTO(metrics)))
        return dto?.toDomain()
    }

    public func latestMetrics(onOrBefore date: LocalDate) async throws -> DayMetrics? {
        let dto: MetricsDTO? = try await api.request(.get("metrics/latest", query: [
            URLQueryItem(name: "onOrBefore", value: date.description)
        ]))
        return dto?.toDomain()
    }
}

public struct HTTPEntriesRepository: EntriesRepository {
    private let api: APIClient
    public init(api: APIClient) { self.api = api }

    public func add(_ draft: EntryDraft, on date: LocalDate) async throws -> LogEntry {
        let dto: EntryDTO = try await api.request(.send(.post, "days/\(date)/entries", body: EntryBodyDTO(draft)))
        return try dto.toDomain()
    }

    public func addFromText(_ text: String, on date: LocalDate) async throws -> [LogEntry] {
        let response: EntriesResponseDTO = try await api.request(
            .send(.post, "days/\(date)/entries/from-text", body: TextBodyDTO(text: text)))
        return try response.entries.map { try $0.toDomain() }
    }

    public func update(id: Int, with draft: EntryDraft) async throws -> LogEntry {
        let dto: EntryDTO = try await api.request(.send(.put, "entries/\(id)", body: EntryBodyDTO(draft)))
        return try dto.toDomain()
    }

    public func delete(id: Int) async throws {
        try await api.requestVoid(.delete("entries/\(id)"))
    }
}

public struct HTTPCatalogRepository: CatalogRepository {
    private let api: APIClient
    public init(api: APIClient) { self.api = api }

    public func search(_ query: String) async throws -> [CatalogItem] {
        let dtos: [CatalogItemDTO] = try await api.request(.get("catalog", query: [URLQueryItem(name: "q", value: query)]))
        return dtos.map { $0.toDomain() }
    }
}
