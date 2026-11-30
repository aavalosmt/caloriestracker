import Foundation
import Observation
import SwiftUI

/// Decide el estado nuevo y los efectos. Sin I/O y sin leer el reloj.
public protocol Reducer<State, Intent, Event>: Sendable {
    associatedtype State: Equatable
    associatedtype Intent: Sendable
    associatedtype Event: Sendable

    func reduce(_ state: inout State, _ intent: Intent) -> [Effect<Intent, Event>]
}

/// Trabajo que sale del reducer. Lo asíncrono regresa como un intent nuevo.
public enum Effect<Intent: Sendable, Event: Sendable>: Sendable {
    /// Llama un caso de uso y regresa un intent. Con `id`, cancela el efecto anterior con el mismo id.
    case task(id: String?, work: @Sendable () async -> Intent?)
    /// Stream largo (p. ej. cambios de sesión).
    case stream(id: String?, make: @Sendable () -> AsyncStream<Intent>)
    /// Cancela el efecto en curso con ese id.
    case cancel(String)
    /// Evento de una sola vez: navegar, toast.
    case emit(Event)

    public static func run(id: String? = nil, _ work: @escaping @Sendable () async -> Intent?) -> Self {
        .task(id: id, work: work)
    }

    public static func observe(id: String? = nil, _ stream: @escaping @Sendable () -> AsyncStream<Intent>) -> Self {
        .stream(id: id, make: stream)
    }
}

/// Recibe intents, los procesa en orden en el MainActor y expone `state` (@Observable) y eventos por AsyncStream.
@MainActor @Observable
public final class Store<R: Reducer> {
    public private(set) var state: R.State

    @ObservationIgnored private let reducer: R
    @ObservationIgnored private let tasks = TaskBag()
    @ObservationIgnored private var eventSinks: [UUID: AsyncStream<R.Event>.Continuation] = [:]

    public init(initial: R.State, reducer: R) {
        state = initial
        self.reducer = reducer
    }

    deinit {
        tasks.cancelAll()
    }

    /// Procesa el intent en el acto, en el MainActor y en orden de llegada.
    /// Es síncrono a propósito: un TextField necesita ver su nuevo valor en el mismo ciclo,
    /// si no, al escribir rápido se pierden letras. Lo asíncrono vive en los efectos,
    /// cuyos resultados regresan por aquí como intents nuevos.
    public func send(_ intent: R.Intent) {
        process(intent)
    }

    /// Eventos de una sola vez. Cada suscriptor recibe su propio stream (sobrevive a cambios de pestaña).
    public func events() -> AsyncStream<R.Event> {
        let (stream, sink) = AsyncStream.makeStream(of: R.Event.self)
        let id = UUID()
        eventSinks[id] = sink
        sink.onTermination = { [weak self] _ in
            Task { @MainActor in self?.eventSinks[id] = nil }
        }
        return stream
    }

    /// Binding de SwiftUI que lee del estado y escribe mandando un intent.
    public func binding<Value>(_ get: @escaping (R.State) -> Value, send intent: @escaping (Value) -> R.Intent) -> Binding<Value> {
        Binding(get: { get(self.state) }, set: { self.send(intent($0)) })
    }

    private func process(_ intent: R.Intent) {
        for effect in reducer.reduce(&state, intent) {
            switch effect {
            case .task(let id, let work):
                start(id: id) { [weak self] in
                    if let next = await work(), !Task.isCancelled { self?.send(next) }
                }
            case .stream(let id, let makeStream):
                start(id: id) { [weak self] in
                    for await next in makeStream() {
                        guard !Task.isCancelled else { return }
                        self?.send(next)
                    }
                }
            case .cancel(let id):
                tasks.cancel(key: id)
            case .emit(let event):
                for sink in eventSinks.values { sink.yield(event) }
            }
        }
    }

    private func start(id: String?, _ operation: @escaping @MainActor () async -> Void) {
        let key = id ?? UUID().uuidString
        tasks.cancel(key: key)
        let token = UUID()
        let task = Task { [tasks] in
            await operation()
            tasks.remove(key: key, ifToken: token)
        }
        tasks.insert(key: key, task, token: token)
    }
}

/// Tareas en curso por id. Es una clase con lock para poder cancelarlas desde el deinit del Store.
final class TaskBag: @unchecked Sendable {
    private let lock = NSLock()
    private var tasks: [String: (token: UUID, task: Task<Void, Never>)] = [:]

    func insert(key: String, _ task: Task<Void, Never>, token: UUID = UUID()) {
        lock.withLock { tasks[key] = (token, task) }
    }

    func cancel(key: String) {
        lock.withLock { tasks.removeValue(forKey: key) }?.task.cancel()
    }

    func remove(key: String, ifToken token: UUID) {
        lock.withLock {
            if tasks[key]?.token == token { tasks[key] = nil }
        }
    }

    func cancelAll() {
        let all = lock.withLock {
            defer { tasks.removeAll() }
            return Array(tasks.values)
        }
        all.forEach { $0.task.cancel() }
    }
}
