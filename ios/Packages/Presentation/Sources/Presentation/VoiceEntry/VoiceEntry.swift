import SwiftUI
import Domain

public struct VoiceEntryState: Equatable, Sendable {
    public var date: LocalDate
    public var transcript = ""
    public var isListening = false
    public var isSending = false
    public var errors: [String] = []
    public var permissionDenied = false

    public init(date: LocalDate) { self.date = date }
}

public enum VoiceEntryIntent: Sendable {
    case micTapped
    case permissionResolved(Bool)
    case partialTranscript(String)
    /// El dictado terminó solo; con mensaje si falló.
    case listeningEnded(String?)
    case transcriptChanged(String)
    case sendTapped
    case sent(Result<[LogEntry], AppError>)
}

public enum VoiceEntryEvent: Sendable, Equatable {
    case saved(String)
}

public struct VoiceEntryReducer: Reducer {
    static let deniedMessage = "Activa el micrófono y el reconocimiento de voz en Ajustes"

    let addFromText: AddEntriesFromTextUseCase
    let speech: any SpeechTranscriber
    var locale = "es-MX"

    public init(addFromText: AddEntriesFromTextUseCase, speech: any SpeechTranscriber, locale: String = "es-MX") {
        self.addFromText = addFromText
        self.speech = speech
        self.locale = locale
    }

    public func reduce(_ state: inout VoiceEntryState, _ intent: VoiceEntryIntent) -> [Effect<VoiceEntryIntent, VoiceEntryEvent>] {
        switch intent {
        case .micTapped:
            guard !state.isSending else { return [] }
            if state.isListening {
                state.isListening = false
                return [.cancel("speech")] + send(&state)
            }
            state.errors = []
            state.permissionDenied = false
            let speech = speech
            return [.run(id: "permission") { .permissionResolved(await speech.requestAuthorization()) }]

        case .permissionResolved(let granted):
            guard granted else {
                state.permissionDenied = true
                state.errors = [Self.deniedMessage]
                return []
            }
            state.isListening = true
            state.errors = []
            let (speech, locale) = (speech, locale)
            return [.observe(id: "speech") { Self.partials(speech, locale: locale) }]

        case .partialTranscript(let text):
            guard state.isListening else { return [] }
            state.transcript = text
            return []

        case .listeningEnded(let message):
            // Si ya se detuvo a mano (isListening == false) el envío ocurrió en micTapped: se ignora.
            guard state.isListening else { return [] }
            state.isListening = false
            if let message {
                state.errors = [message]
                return []
            }
            return send(&state) // terminó solo (silencio): se registra igual que con "Registrar"

        case .transcriptChanged(let text):
            state.transcript = text
            state.errors = []
            return []

        case .sendTapped:
            var effects: [Effect<VoiceEntryIntent, VoiceEntryEvent>] = []
            if state.isListening {
                state.isListening = false
                effects.append(.cancel("speech"))
            }
            return effects + send(&state)

        case .sent(.success(let entries)):
            state.isSending = false
            return [.emit(.saved(Self.summary(entries)))]
        case .sent(.failure(let error)):
            state.isSending = false // el texto se conserva para editarlo y reintentar
            if case .validation(let messages) = error { state.errors = messages } else { state.errors = [error.userMessage] }
            return []
        }
    }

    private func send(_ state: inout VoiceEntryState) -> [Effect<VoiceEntryIntent, VoiceEntryEvent>] {
        let text = state.transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !state.isSending else { return [] }
        state.isSending = true
        state.errors = []
        let (addFromText, date) = (addFromText, state.date)
        return [.run(id: "send") { .sent(await capture { try await addFromText(text, on: date) }) }]
    }

    /// Convierte el stream que lanza errores en uno de intents.
    private static func partials(_ speech: any SpeechTranscriber, locale: String) -> AsyncStream<VoiceEntryIntent> {
        AsyncStream { continuation in
            let task = Task {
                do {
                    for try await text in speech.transcribe(locale: locale) { continuation.yield(.partialTranscript(text)) }
                    continuation.yield(.listeningEnded(nil))
                } catch is CancellationError {
                } catch {
                    let message = (error as? AppError)?.userMessage ?? "No se pudo escuchar. Intenta de nuevo."
                    continuation.yield(.listeningEnded(message))
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    static func summary(_ entries: [LogEntry]) -> String {
        let kcal = Fmt.kcal(entries.reduce(0) { $0 + $1.total.calories })
        switch entries.count {
        case 0: return "Registrado"
        case 1:
            let entry = entries[0]
            return "Registrado: \(entry.description) \(Fmt.quantity(entry.quantity, entry.serving.unit)) · \(kcal) kcal"
        default: return "Registrados \(entries.count) alimentos · \(kcal) kcal"
        }
    }
}

// MARK: - Vista

struct VoiceEntryScreen: View {
    @State private var store: Store<VoiceEntryReducer>
    @Environment(\.dismiss) private var dismiss
    let onSaved: (String) -> Void

    init(dependencies: AppDependencies, date: LocalDate, onSaved: @escaping (String) -> Void) {
        self.onSaved = onSaved
        _store = State(initialValue: Store(initial: VoiceEntryState(date: date), reducer: VoiceEntryReducer(
            addFromText: dependencies.addEntriesFromText, speech: dependencies.speech
        )))
    }

    private var state: VoiceEntryState { store.state }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack {
                        Spacer()
                        micButton
                        Spacer()
                    }
                    .listRowBackground(Color.clear)
                    Text(state.isListening ? "Escuchando… se registra al terminar" : "Toca el micrófono y di qué comiste")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                        .listRowBackground(Color.clear)
                }

                Section {
                    TextField("Ej. 120 g de arroz blanco y 2 huevos",
                              text: store.binding({ $0.transcript }, send: VoiceEntryIntent.transcriptChanged), axis: .vertical)
                        .lineLimit(2...6)
                        .disabled(state.isSending)
                    Button { store.send(.sendTapped) } label: {
                        HStack {
                            Spacer()
                            if state.isSending { ProgressView() } else { Text("Registrar").bold() }
                            Spacer()
                        }
                    }
                    .disabled(state.transcript.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || state.isSending)
                } footer: {
                    Text("El agente calcula calorías y macros y lo agrega a este día.")
                }

                if !state.errors.isEmpty {
                    Section {
                        ErrorList(messages: state.errors)
                        if state.permissionDenied {
                            Text("Aun así puedes escribir lo que comiste arriba.").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .navigationTitle("Registrar por voz")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
            }
            .interactiveDismissDisabled(state.isSending)
            .task {
                for await event in store.events() {
                    switch event {
                    case .saved(let message):
                        onSaved(message)
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private var micButton: some View {
        Button { store.send(.micTapped) } label: {
            Image(systemName: state.isListening ? "stop.fill" : "mic.fill")
                .font(.system(size: 34, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 84, height: 84)
                .background(Circle().fill(state.isListening ? Color.red : Color.accentColor))
                .phaseAnimator(state.isListening ? [1.0, 1.12] : [1.0]) { content, scale in
                    content.scaleEffect(scale)
                } animation: { _ in .easeInOut(duration: 0.7) }
        }
        .buttonStyle(.plain)
        .disabled(state.isSending)
        .accessibilityLabel(state.isListening ? "Detener y registrar" : "Empezar a dictar")
    }
}
