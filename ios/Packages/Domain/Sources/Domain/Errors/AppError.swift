import Foundation

/// Todos los errores que la app sabe manejar. La capa Data traduce las respuestas HTTP a estos casos.
public enum AppError: Error, Equatable, Sendable {
    /// Sin red, timeout o 5xx.
    case offline
    /// Token inválido o vencido: hay que volver a Login.
    case unauthorized
    /// Email/contraseña incorrectos (login o contraseña actual al cambiarla). No cierra la sesión.
    case invalidCredentials(String)
    /// 400 con `details`.
    case validation([String])
    case notFound
    case conflict(String)
    case rateLimited
    /// Cualquier otro error con el mensaje del servidor.
    case server(String)

    public var userMessage: String {
        switch self {
        case .offline: "Sin conexión. Revisa tu red e intenta de nuevo."
        case .unauthorized: "Tu sesión expiró. Inicia sesión de nuevo."
        case .invalidCredentials(let message): message
        case .validation(let messages): messages.joined(separator: "\n")
        case .notFound: "Ya no existe. Actualiza la pantalla."
        case .conflict(let message): message
        case .rateLimited: "Demasiados intentos, espera un momento."
        case .server(let message): message
        }
    }
}

/// Convierte un `async throws` en `Result<_, AppError>` para que los efectos regresen un intent.
public func capture<T: Sendable>(_ work: () async throws -> T) async -> Result<T, AppError> {
    do {
        return .success(try await work())
    } catch let error as AppError {
        return .failure(error)
    } catch is CancellationError {
        return .failure(.offline)
    } catch {
        return .failure(.server(error.localizedDescription))
    }
}
