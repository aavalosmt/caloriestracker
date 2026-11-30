import Foundation
import Domain

/// Abstracción mínima de la red para poder probar el cliente sin URLSession real.
public protocol HTTPTransport: Sendable {
    func data(for request: URLRequest) async throws -> (Data, URLResponse)
}

extension URLSession: HTTPTransport {}

public enum HTTPMethod: String, Sendable {
    case get = "GET", post = "POST", put = "PUT", delete = "DELETE"
}

/// Una petición a `/api/v1`.
public struct Endpoint: Sendable {
    var method: HTTPMethod
    var path: String
    var query: [URLQueryItem] = []
    var body: Data?
    var authenticated = true

    static func get(_ path: String, query: [URLQueryItem] = []) -> Endpoint {
        Endpoint(method: .get, path: path, query: query)
    }

    static func send(_ method: HTTPMethod, _ path: String, body: some Encodable, authenticated: Bool = true) -> Endpoint {
        Endpoint(method: method, path: path, body: try? APIClient.encoder.encode(body), authenticated: authenticated)
    }

    static func delete(_ path: String) -> Endpoint {
        Endpoint(method: .delete, path: path)
    }
}

/// Cliente HTTP de la API. Agrega el token, decodifica y traduce errores a `AppError`.
public actor APIClient {
    static let encoder = JSONEncoder()
    static let decoder = JSONDecoder()

    private let baseURL: URL
    private let transport: any HTTPTransport
    private let session: SessionStore

    public init(baseURL: URL, session: SessionStore, transport: any HTTPTransport = APIClient.defaultTransport) {
        self.baseURL = baseURL.appendingPathComponent("api/v1")
        self.session = session
        self.transport = transport
    }

    public static var defaultTransport: any HTTPTransport {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 15
        configuration.waitsForConnectivity = false
        return URLSession(configuration: configuration)
    }

    func request<T: Decodable & Sendable>(_ endpoint: Endpoint, as type: T.Type = T.self) async throws -> T {
        let data = try await perform(endpoint)
        do {
            return try APIClient.decoder.decode(T.self, from: data)
        } catch {
            throw AppError.server("Respuesta inesperada del servidor")
        }
    }

    func requestVoid(_ endpoint: Endpoint) async throws {
        _ = try await perform(endpoint)
    }

    private func perform(_ endpoint: Endpoint) async throws -> Data {
        var components = URLComponents(url: baseURL.appendingPathComponent(endpoint.path), resolvingAgainstBaseURL: false)!
        if !endpoint.query.isEmpty { components.queryItems = endpoint.query }

        var request = URLRequest(url: components.url!)
        request.httpMethod = endpoint.method.rawValue
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body = endpoint.body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if endpoint.authenticated {
            guard let token = await session.token() else { throw AppError.unauthorized }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await transport.data(for: request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch {
            throw AppError.offline
        }

        guard let http = response as? HTTPURLResponse else { throw AppError.offline }
        guard !(200..<300).contains(http.statusCode) else { return data }

        let error = APIClient.mapError(status: http.statusCode, body: data)
        if error == .unauthorized, endpoint.authenticated {
            await session.clear() // token vencido o invalidado: la raíz vuelve a Login
        }
        throw error
    }

    /// Traduce `{ error: { code, message, details? } }` y el status HTTP a `AppError`.
    static func mapError(status: Int, body: Data) -> AppError {
        let payload = (try? decoder.decode(ErrorEnvelopeDTO.self, from: body))?.error
        let message = payload?.message ?? "Error del servidor (\(status))"

        switch status {
        case 400:
            if let details = payload?.details, !details.isEmpty { return .validation(details) }
            return .validation([message])
        case 401:
            return payload?.code == "invalid_credentials" ? .invalidCredentials(message) : .unauthorized
        case 404: return .notFound
        case 409: return .conflict(message)
        case 429: return .rateLimited
        case 500...:
            // Un código conocido (p. ej. ai_unavailable) trae un mensaje pensado para el usuario.
            if let code = payload?.code, code != "internal_error" { return .server(message) }
            return .offline
        default: return .server(message)
        }
    }
}
