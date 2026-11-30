import Foundation
import Domain

/// Arma la capa Data completa a partir de la URL base. La usa la raíz de composición (App).
public struct DataLayer: Sendable {
    public let sessions: any SessionRepository
    public let days: any DaysRepository
    public let entries: any EntriesRepository
    public let catalog: any CatalogRepository
    public let speech: any SpeechTranscriber

    public init(baseURL: URL, tokens: any TokenStore = KeychainTokenStore(),
                transport: any HTTPTransport = APIClient.defaultTransport) {
        let store = SessionStore(tokens: tokens)
        let api = APIClient(baseURL: baseURL, session: store, transport: transport)
        sessions = HTTPSessionRepository(api: api, store: store)
        days = HTTPDaysRepository(api: api)
        entries = HTTPEntriesRepository(api: api)
        catalog = HTTPCatalogRepository(api: api)
        speech = AppleSpeechTranscriber()
    }
}
