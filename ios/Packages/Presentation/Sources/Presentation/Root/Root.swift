import SwiftUI
import Domain

public struct RootState: Equatable, Sendable {
    public enum Phase: Equatable, Sendable {
        case launching
        case signedOut
        case signedIn(Session)
    }
    public var phase: Phase = .launching
    public init() {}
}

public enum RootIntent: Sendable {
    case appeared
    case sessionChanged(Session?)
}

public enum RootEvent: Sendable {}

/// Escucha la sesión: login, logout y cualquier 401 (que borra el token en Data) cambian la pantalla.
public struct RootReducer: Reducer {
    let observeSession: ObserveSessionUseCase

    public init(observeSession: ObserveSessionUseCase) { self.observeSession = observeSession }

    public func reduce(_ state: inout RootState, _ intent: RootIntent) -> [Effect<RootIntent, RootEvent>] {
        switch intent {
        case .appeared:
            let observe = observeSession
            return [.observe(id: "session") {
                let sessions = observe()
                return AsyncStream { continuation in
                    let task = Task {
                        for await session in sessions { continuation.yield(.sessionChanged(session)) }
                        continuation.finish()
                    }
                    continuation.onTermination = { _ in task.cancel() }
                }
            }]
        case .sessionChanged(let session):
            state.phase = session.map(RootState.Phase.signedIn) ?? .signedOut
            return []
        }
    }
}

/// Raíz de navegación: Login o las pestañas.
public struct RootView: View {
    private let dependencies: AppDependencies
    @State private var store: Store<RootReducer>

    public init(dependencies: AppDependencies) {
        self.dependencies = dependencies
        _store = State(initialValue: Store(initial: RootState(), reducer: RootReducer(observeSession: dependencies.observeSession)))
    }

    public var body: some View {
        Group {
            switch store.state.phase {
            case .launching:
                ProgressView()
            case .signedOut:
                LoginView(store: Store(initial: LoginState(), reducer: LoginReducer(login: dependencies.login)))
                    .transition(.opacity)
            case .signedIn(let session):
                MainTabView(dependencies: dependencies, session: session)
                    .id(session.email)
                    .transition(.opacity)
            }
        }
        .animation(.default, value: store.state.phase)
        .task { store.send(.appeared) }
    }
}

struct MainTabView: View {
    let dependencies: AppDependencies
    let session: Session

    var body: some View {
        TabView {
            DayScreen(dependencies: dependencies)
                .tabItem { Label("Hoy", systemImage: "sun.max") }
            CalendarScreen(dependencies: dependencies)
                .tabItem { Label("Calendario", systemImage: "calendar") }
            AccountScreen(dependencies: dependencies, email: session.email)
                .tabItem { Label("Cuenta", systemImage: "person.crop.circle") }
        }
    }
}
