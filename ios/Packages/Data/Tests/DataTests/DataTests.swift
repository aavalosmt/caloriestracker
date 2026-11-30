import Foundation
import Testing
@testable import Data
import Domain

/// Transporte falso: responde con lo que se le programe y guarda las peticiones.
final class StubTransport: HTTPTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var responses: [(Int, Data)]
    private(set) var requests: [URLRequest] = []

    init(_ responses: [(Int, String)]) {
        self.responses = responses.map { ($0.0, Data($0.1.utf8)) }
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let (status, body) = lock.withLock {
            requests.append(request)
            return responses.removeFirst()
        }
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
        return (body, response)
    }
}

func fixture(_ name: String) throws -> String {
    let url = try #require(Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Fixtures"))
    return try String(contentsOf: url, encoding: .utf8)
}

let baseURL = URL(string: "https://example.test")!
let validSession = StoredSession(token: "abc", email: "yo@example.com", expiresAt: .distantFuture)

@Suite struct MappingTests {
    @Test func dayFixtureMapsToDomain() throws {
        let dto = try JSONDecoder().decode(DayDTO.self, from: Data(try fixture("day").utf8))
        let day = try dto.toDomain()

        #expect(day.date == LocalDate(year: 2026, month: 11, day: 29))
        #expect(day.entries.count == 2)
        let rice = day.entries[0]
        #expect(rice.total.calories == 156)
        #expect(rice.quantity == 120)
        #expect(rice.serving == Serving(amount: 100, unit: .grams,
                                        perServing: Nutrients(calories: 130, protein: 2.7, carbs: 28, fat: 0.3)))
        #expect(day.entries[1].kind == .exercise)
        #expect(day.entries[1].serving.unit == .minutes)
        #expect(day.balance == Balance(value: 2592, status: .deficit))
        #expect(day.metrics?.sex == .male)
        #expect(day.metrics?.estimatedRequirement == 2448)
    }

    @Test func superavitMapsToSurplus() throws {
        let json = #"{"date":"2026-11-28","metrics":null,"entries":[],"totals":{"ingest":0,"exercise":0,"net":0,"protein":0,"carbs":0,"fat":0},"requirement":0,"balance":{"value":12.5,"status":"superavit"}}"#
        let day = try JSONDecoder().decode(DayDTO.self, from: Data(json.utf8)).toDomain()
        #expect(day.balance.status == .surplus)
        #expect(day.metrics == nil)
    }

    @Test func entryBodyUsesApiFieldNames() throws {
        let draft = EntryDraft(description: "Arroz", kind: .ingest, servingAmount: 100, servingUnit: .grams,
                               perServing: Nutrients(calories: 130, protein: 2.7, carbs: 28, fat: 0.3), quantity: 120)
        let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(EntryBodyDTO(draft))) as! [String: Any]
        #expect(object["servingUnit"] as? String == "g")
        #expect(object["type"] as? String == "ingest")
        #expect(object["quantity"] as? Double == 120)
    }
}

@Suite struct APIClientTests {
    @Test func sendsBearerTokenAndDecodesDay() async throws {
        let transport = StubTransport([(200, try fixture("day"))])
        let store = SessionStore(tokens: InMemoryTokenStore(validSession))
        let days = HTTPDaysRepository(api: APIClient(baseURL: baseURL, session: store, transport: transport))

        let day = try await days.day(LocalDate(year: 2026, month: 11, day: 29))

        #expect(day.totals.net == -144)
        let request = try #require(transport.requests.first)
        #expect(request.url?.absoluteString == "https://example.test/api/v1/days/2026-11-29")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer abc")
    }

    @Test func unauthorizedClearsTheSession() async throws {
        let tokens = InMemoryTokenStore(validSession)
        let store = SessionStore(tokens: tokens)
        let transport = StubTransport([(401, #"{"error":{"code":"invalid_token","message":"Token inválido"}}"#)])
        let days = HTTPDaysRepository(api: APIClient(baseURL: baseURL, session: store, transport: transport))

        await #expect(throws: AppError.unauthorized) {
            try await days.day(LocalDate(year: 2026, month: 11, day: 29))
        }
        #expect(tokens.load() == nil)
        #expect(await store.session == nil)
    }

    @Test func wrongCurrentPasswordKeepsTheSession() async throws {
        let tokens = InMemoryTokenStore(validSession)
        let store = SessionStore(tokens: tokens)
        let transport = StubTransport([(401, #"{"error":{"code":"invalid_credentials","message":"La contraseña actual no es correcta"}}"#)])
        let sessions = HTTPSessionRepository(api: APIClient(baseURL: baseURL, session: store, transport: transport), store: store)

        await #expect(throws: AppError.invalidCredentials("La contraseña actual no es correcta")) {
            try await sessions.changePassword(current: "malamala", new: "nueva12345")
        }
        #expect(tokens.load() != nil)
    }

    @Test func validationDetailsAreSurfaced() {
        let body = Data(#"{"error":{"code":"validation_error","message":"Datos inválidos","details":["quantity debe ser mayor que 0"]}}"#.utf8)
        #expect(APIClient.mapError(status: 400, body: body) == .validation(["quantity debe ser mayor que 0"]))
        #expect(APIClient.mapError(status: 429, body: Data()) == .rateLimited)
        #expect(APIClient.mapError(status: 503, body: Data()) == .offline)
    }

    @Test func aiErrorsReachTheUserButGenericServerErrorsStayOffline() {
        let unavailable = Data(#"{"error":{"code":"ai_unavailable","message":"El agente nutricional no está configurado"}}"#.utf8)
        let aiError = Data(#"{"error":{"code":"ai_error","message":"El agente no pudo interpretar el texto"}}"#.utf8)
        let internalError = Data(#"{"error":{"code":"internal_error","message":"Error interno"}}"#.utf8)
        #expect(APIClient.mapError(status: 503, body: unavailable) == .server("El agente nutricional no está configurado"))
        #expect(APIClient.mapError(status: 502, body: aiError) == .server("El agente no pudo interpretar el texto"))
        #expect(APIClient.mapError(status: 500, body: internalError) == .offline)
    }

    @Test func addFromTextPostsTextAndMapsEntries() async throws {
        let entry = #"{"id":%d,"date":"2026-11-29","description":"Arroz","type":"ingest","catalogItemId":null,"serving":{"amount":100,"unit":"g","calories":130,"protein":2.7,"carbs":28,"fat":0.3},"quantity":120,"total":{"calories":156,"protein":3.2,"carbs":33.6,"fat":0.4}}"#
        let body = "{\"entries\":[\(String(format: entry, 1)),\(String(format: entry, 2))]}"
        let transport = StubTransport([(201, body)])
        let store = SessionStore(tokens: InMemoryTokenStore(validSession))
        let entries = HTTPEntriesRepository(api: APIClient(baseURL: baseURL, session: store, transport: transport))

        let result = try await entries.addFromText("120g de arroz", on: LocalDate(year: 2026, month: 11, day: 29))

        #expect(result.map(\.id) == [1, 2])
        let request = try #require(transport.requests.first)
        #expect(request.httpMethod == "POST")
        #expect(request.url?.path == "/api/v1/days/2026-11-29/entries/from-text")
        let json = try JSONSerialization.jsonObject(with: try #require(request.httpBody)) as? [String: Any]
        #expect(json?["text"] as? String == "120g de arroz")
    }

    @Test func loginStoresTokenAndNotifiesObservers() async throws {
        let tokens = InMemoryTokenStore()
        let store = SessionStore(tokens: tokens)
        let transport = StubTransport([(200, #"{"token":"t1","expiresAt":"2026-12-29T10:00:00.000Z","user":{"id":1,"email":"yo@example.com"}}"#)])
        let sessions = HTTPSessionRepository(api: APIClient(baseURL: baseURL, session: store, transport: transport), store: store)

        var updates = sessions.sessionUpdates().makeAsyncIterator()
        #expect(await updates.next() == .some(nil))

        let session = try await sessions.login(email: "yo@example.com", password: "secreto123")
        #expect(session.email == "yo@example.com")
        #expect(tokens.load()?.token == "t1")
        #expect(await updates.next()??.email == "yo@example.com")
        #expect(transport.requests.first?.value(forHTTPHeaderField: "Authorization") == nil)
    }

    @Test func expiredStoredTokenIsDiscarded() async {
        let expired = StoredSession(token: "old", email: "yo@example.com", expiresAt: Date(timeIntervalSince1970: 0))
        let tokens = InMemoryTokenStore(expired)
        let store = SessionStore(tokens: tokens)
        #expect(await store.session == nil)
        #expect(tokens.load() == nil)
    }
}
