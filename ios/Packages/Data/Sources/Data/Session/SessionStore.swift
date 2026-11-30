import Foundation
import Security
import Domain

/// Lo que se guarda en Keychain: el token y lo mínimo para mostrar la sesión.
public struct StoredSession: Codable, Equatable, Sendable {
    public var token: String
    public var email: String
    public var expiresAt: Date

    var session: Session { Session(email: email, expiresAt: expiresAt) }
}

public protocol TokenStore: Sendable {
    func load() -> StoredSession?
    func save(_ session: StoredSession)
    func clear()
}

/// Guarda la sesión en Keychain, accesible solo en este dispositivo después del primer desbloqueo.
public struct KeychainTokenStore: TokenStore {
    private let service: String
    private let account = "session"

    public init(service: String = "com.aavalosmt.CaloriasTracker") {
        self.service = service
    }

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: account]
    }

    public func load() -> StoredSession? {
        var query = query
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(StoredSession.self, from: data)
    }

    public func save(_ session: StoredSession) {
        guard let data = try? JSONEncoder().encode(session) else { return }
        SecItemDelete(query as CFDictionary)
        var attributes = query
        attributes[kSecValueData as String] = data
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(attributes as CFDictionary, nil)
    }

    public func clear() {
        SecItemDelete(query as CFDictionary)
    }
}

/// Para pruebas y previews.
public final class InMemoryTokenStore: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var stored: StoredSession?

    public init(_ stored: StoredSession? = nil) { self.stored = stored }

    public func load() -> StoredSession? { lock.withLock { stored } }
    public func save(_ session: StoredSession) { lock.withLock { stored = session } }
    public func clear() { lock.withLock { stored = nil } }
}

/// Fuente de verdad de la sesión: lee y escribe el TokenStore y avisa a quien observe.
public actor SessionStore {
    private let tokens: any TokenStore
    private let now: @Sendable () -> Date
    private var current: StoredSession?
    private var observers: [UUID: AsyncStream<Session?>.Continuation] = [:]

    public init(tokens: any TokenStore, now: @escaping @Sendable () -> Date = Date.init) {
        self.tokens = tokens
        self.now = now
        let loaded = tokens.load()
        if let loaded, loaded.expiresAt > now() {
            current = loaded
        } else {
            if loaded != nil { tokens.clear() }
            current = nil
        }
    }

    func token() -> String? {
        guard let current else { return nil }
        guard current.expiresAt > now() else {
            clear()
            return nil
        }
        return current.token
    }

    var session: Session? { current?.session }

    func store(_ session: StoredSession) {
        tokens.save(session)
        current = session
        broadcast()
    }

    func clear() {
        guard current != nil else { return }
        tokens.clear()
        current = nil
        broadcast()
    }

    /// Emite la sesión actual y después cada cambio.
    public nonisolated func updates() -> AsyncStream<Session?> {
        let (stream, continuation) = AsyncStream.makeStream(of: Session?.self, bufferingPolicy: .bufferingNewest(1))
        let id = UUID()
        Task { await self.add(id, continuation) }
        continuation.onTermination = { [weak self] _ in
            Task { await self?.remove(id) }
        }
        return stream
    }

    private func add(_ id: UUID, _ continuation: AsyncStream<Session?>.Continuation) {
        observers[id] = continuation
        continuation.yield(session)
    }

    private func remove(_ id: UUID) {
        observers[id] = nil
    }

    private func broadcast() {
        let value = session
        for continuation in observers.values { continuation.yield(value) }
    }
}
