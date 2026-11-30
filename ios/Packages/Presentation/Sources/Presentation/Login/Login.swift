import SwiftUI
import Domain

public struct LoginState: Equatable, Sendable {
    public var email = ""
    public var password = ""
    public var isSubmitting = false
    public var errorMessage: String?

    public init() {}

    var canSubmit: Bool { !isSubmitting && !email.isEmpty && !password.isEmpty }
}

public enum LoginIntent: Sendable {
    case emailChanged(String)
    case passwordChanged(String)
    case submitTapped
    case loginFinished(Result<Session, AppError>)
}

/// El cambio a las pestañas lo hace RootView al observar la sesión; Login no necesita eventos.
public enum LoginEvent: Sendable {}

public struct LoginReducer: Reducer {
    let login: LoginUseCase

    public init(login: LoginUseCase) { self.login = login }

    public func reduce(_ state: inout LoginState, _ intent: LoginIntent) -> [Effect<LoginIntent, LoginEvent>] {
        switch intent {
        case .emailChanged(let email):
            state.email = email
            state.errorMessage = nil
            return []
        case .passwordChanged(let password):
            state.password = password
            state.errorMessage = nil
            return []
        case .submitTapped:
            guard !state.isSubmitting else { return [] }
            state.isSubmitting = true
            state.errorMessage = nil
            let (email, password, login) = (state.email, state.password, login)
            return [.run { .loginFinished(await capture { try await login(email: email, password: password) }) }]
        case .loginFinished(.success):
            state.isSubmitting = false
            state.password = ""
            return []
        case .loginFinished(.failure(let error)):
            state.isSubmitting = false
            state.errorMessage = error == .unauthorized ? "Email o contraseña incorrectos" : error.userMessage
            return []
        }
    }
}

struct LoginView: View {
    @State var store: Store<LoginReducer>
    @FocusState private var focus: Field?

    enum Field { case email, password }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(spacing: 8) {
                        Image(systemName: "flame.fill")
                            .font(.system(size: 48))
                            .foregroundStyle(.orange.gradient)
                        Text("Calorías Tracker").font(.title2.bold())
                        Text("Inicia sesión con tu cuenta").foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }

                Section {
                    TextField("Email", text: store.binding({ $0.email }, send: LoginIntent.emailChanged))
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focus, equals: .email)
                        .submitLabel(.next)
                        .onSubmit { focus = .password }
                    SecureField("Contraseña", text: store.binding({ $0.password }, send: LoginIntent.passwordChanged))
                        .textContentType(.password)
                        .focused($focus, equals: .password)
                        .submitLabel(.go)
                        .onSubmit { store.send(.submitTapped) }
                } footer: {
                    if let message = store.state.errorMessage {
                        Text(message).foregroundStyle(.red)
                    }
                }

                Section {
                    Button {
                        store.send(.submitTapped)
                    } label: {
                        HStack {
                            Spacer()
                            if store.state.isSubmitting { ProgressView() } else { Text("Iniciar sesión").bold() }
                            Spacer()
                        }
                    }
                    .disabled(!store.state.canSubmit)
                }
            }
            .onAppear { focus = .email }
        }
    }
}
