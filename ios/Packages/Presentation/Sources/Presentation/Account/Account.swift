import SwiftUI
import Domain

public struct AccountState: Equatable, Sendable {
    public var email: String
    public var currentPassword = ""
    public var newPassword = ""
    public var confirmation = ""
    public var isSaving = false
    public var errors: [String] = []
    public var successMessage: String?

    public init(email: String) { self.email = email }

    var canSave: Bool { !isSaving && !currentPassword.isEmpty && !newPassword.isEmpty && !confirmation.isEmpty }
}

public enum PasswordField: Sendable { case current, new, confirmation }

public enum AccountIntent: Sendable {
    case passwordFieldChanged(PasswordField, String)
    case changePasswordTapped
    case passwordChanged(Result<Void, AppError>)
    case logoutTapped
    case loggedOut
}

public enum AccountEvent: Sendable, Equatable { case toast(String) }

public struct AccountReducer: Reducer {
    let changePassword: ChangePasswordUseCase
    let logout: LogoutUseCase

    public init(changePassword: ChangePasswordUseCase, logout: LogoutUseCase) {
        self.changePassword = changePassword
        self.logout = logout
    }

    public func reduce(_ state: inout AccountState, _ intent: AccountIntent) -> [Effect<AccountIntent, AccountEvent>] {
        switch intent {
        case .passwordFieldChanged(let field, let text):
            switch field {
            case .current: state.currentPassword = text
            case .new: state.newPassword = text
            case .confirmation: state.confirmation = text
            }
            state.errors = []
            state.successMessage = nil
            return []
        case .changePasswordTapped:
            guard !state.isSaving else { return [] }
            state.isSaving = true
            state.errors = []
            let (current, new, confirmation, change) = (state.currentPassword, state.newPassword, state.confirmation, changePassword)
            return [.run { .passwordChanged(await capture { try await change(current: current, new: new, confirmation: confirmation) }) }]
        case .passwordChanged(.success):
            state.isSaving = false
            state.currentPassword = ""
            state.newPassword = ""
            state.confirmation = ""
            state.successMessage = "Contraseña actualizada. Las otras sesiones se cerraron."
            return [.emit(.toast("Contraseña actualizada"))]
        case .passwordChanged(.failure(let error)):
            state.isSaving = false
            if case .validation(let messages) = error { state.errors = messages } else { state.errors = [error.userMessage] }
            return []
        case .logoutTapped:
            let logout = logout
            return [.run { await logout(); return .loggedOut }]
        case .loggedOut:
            return [] // RootView vuelve a Login al observar la sesión
        }
    }
}

// MARK: - Vista

struct AccountScreen: View {
    @State private var store: Store<AccountReducer>
    @State private var toast: String?
    @State private var confirmingLogout = false

    init(dependencies: AppDependencies, email: String) {
        _store = State(initialValue: Store(initial: AccountState(email: email), reducer: AccountReducer(
            changePassword: dependencies.changePassword, logout: dependencies.logout
        )))
    }

    private var state: AccountState { store.state }

    private func field(_ field: PasswordField, _ keyPath: KeyPath<AccountState, String>) -> Binding<String> {
        store.binding({ $0[keyPath: keyPath] }, send: { .passwordFieldChanged(field, $0) })
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Sesión") {
                    LabeledContent("Email", value: state.email)
                }

                Section {
                    SecureField("Contraseña actual", text: field(.current, \.currentPassword))
                        .textContentType(.password)
                    SecureField("Nueva contraseña", text: field(.new, \.newPassword))
                        .textContentType(.newPassword)
                    SecureField("Confirmar nueva contraseña", text: field(.confirmation, \.confirmation))
                        .textContentType(.newPassword)
                    Button {
                        store.send(.changePasswordTapped)
                    } label: {
                        if state.isSaving { ProgressView() } else { Text("Cambiar contraseña") }
                    }
                    .disabled(!state.canSave)
                } header: {
                    Text("Cambiar contraseña")
                } footer: {
                    if !state.errors.isEmpty {
                        ErrorList(messages: state.errors)
                    } else if let message = state.successMessage {
                        Text(message).foregroundStyle(.green)
                    } else {
                        Text("Mínimo 8 caracteres. Cierra la sesión en tus otros dispositivos.")
                    }
                }

                Section {
                    Button("Cerrar sesión", role: .destructive) { confirmingLogout = true }
                }
            }
            .navigationTitle("Cuenta")
            .confirmationDialog("¿Cerrar sesión?", isPresented: $confirmingLogout, titleVisibility: .visible) {
                Button("Cerrar sesión", role: .destructive) { store.send(.logoutTapped) }
            }
            .toast($toast)
            .task {
                for await event in store.events() {
                    switch event {
                    case .toast(let message): toast = message
                    }
                }
            }
        }
    }
}
