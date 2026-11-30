import Foundation

public protocol SessionRepository: Sendable {
    func login(email: String, password: String) async throws -> Session
    func logout() async
    func changePassword(current: String, new: String) async throws
    /// Emite la sesión actual al suscribirse y cada vez que cambia (login, logout, 401).
    func sessionUpdates() -> AsyncStream<Session?>
}

public protocol DaysRepository: Sendable {
    func day(_ date: LocalDate) async throws -> DaySummary
    func days(from: LocalDate, to: LocalDate) async throws -> [DaySummary]
    func saveMetrics(_ metrics: MetricsInput, on date: LocalDate) async throws -> DayMetrics?
    func latestMetrics(onOrBefore date: LocalDate) async throws -> DayMetrics?
}

public protocol EntriesRepository: Sendable {
    func add(_ draft: EntryDraft, on date: LocalDate) async throws -> LogEntry
    func update(id: Int, with draft: EntryDraft) async throws -> LogEntry
    func delete(id: Int) async throws
    /// El servidor interpreta el texto con un agente y crea los registros del día.
    func addFromText(_ text: String, on date: LocalDate) async throws -> [LogEntry]
}

public protocol CatalogRepository: Sendable {
    func search(_ query: String) async throws -> [CatalogItem]
}

/// Convierte voz en texto. Vive en Domain para que Presentation no conozca `Speech` ni `AVFoundation`.
public protocol SpeechTranscriber: Sendable {
    /// Pide permiso de reconocimiento de voz y de micrófono. `false` si falta alguno.
    func requestAuthorization() async -> Bool
    /// Emite la transcripción parcial acumulada. Termina al detener la grabación;
    /// cancelar la tarea que consume el stream detiene el micrófono.
    func transcribe(locale: String) -> AsyncThrowingStream<String, Error>
}
