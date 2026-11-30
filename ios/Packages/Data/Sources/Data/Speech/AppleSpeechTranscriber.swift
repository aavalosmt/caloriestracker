import Foundation
import Domain
import Speech
import AVFoundation

/// Dictado con `SFSpeechRecognizer` y el micrófono (`AVAudioEngine`).
/// Solo se puede grabar en iOS; en macOS (tests de SwiftPM) compila pero falla con un mensaje.
// `Domain.` explícito: el framework Speech también define un `SpeechTranscriber` (iOS 26).
public struct AppleSpeechTranscriber: Domain.SpeechTranscriber {
    public init() {}

    public func requestAuthorization() async -> Bool {
        let speech = await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0 == .authorized) }
        }
        guard speech else { return false }
        #if os(iOS)
        return await AVAudioApplication.requestRecordPermission()
        #else
        return true
        #endif
    }

    public func transcribe(locale: String) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            #if os(iOS)
            guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)), recognizer.isAvailable else {
                continuation.finish(throwing: AppError.server("El reconocimiento de voz no está disponible"))
                return
            }
            let session = RecognitionSession(recognizer: recognizer, continuation: continuation)
            continuation.onTermination = { _ in session.stop() }
            session.start()
            #else
            continuation.finish(throwing: AppError.server("El dictado solo está disponible en iPhone"))
            #endif
        }
    }
}

#if os(iOS)
/// Una grabación en curso. Las callbacks de Speech llegan en hilos propios: el estado va protegido con un lock.
private final class RecognitionSession: @unchecked Sendable {
    private let recognizer: SFSpeechRecognizer
    private let continuation: AsyncThrowingStream<String, Error>.Continuation
    private let lock = NSLock()
    private let engine = AVAudioEngine()
    private let request = SFSpeechAudioBufferRecognitionRequest()
    private var task: SFSpeechRecognitionTask?
    private var stopped = false

    init(recognizer: SFSpeechRecognizer, continuation: AsyncThrowingStream<String, Error>.Continuation) {
        self.recognizer = recognizer
        self.continuation = continuation
        request.shouldReportPartialResults = true
    }

    func start() {
        do {
            let audio = AVAudioSession.sharedInstance()
            try audio.setCategory(.record, mode: .measurement, options: .duckOthers)
            try audio.setActive(true, options: .notifyOthersOnDeactivation)

            let input = engine.inputNode
            let request = request
            input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { buffer, _ in
                request.append(buffer)
            }
            engine.prepare()
            try engine.start()
        } catch {
            fail("No se pudo usar el micrófono")
            return
        }

        let task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self else { return }
            if let result {
                continuation.yield(result.bestTranscription.formattedString)
                if result.isFinal { finish() }
            } else if error != nil {
                finish() // se conserva lo ya transcrito; el error de "sin voz" no es útil al usuario
            }
        }
        lock.withLock { self.task = task }
    }

    /// Detiene el micrófono y cierra el request. Es idempotente.
    func stop() {
        let (first, task): (Bool, SFSpeechRecognitionTask?) = lock.withLock {
            defer { stopped = true }
            return (!stopped, self.task)
        }
        guard first else { return }
        if engine.isRunning {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
        }
        request.endAudio()
        task?.cancel()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func finish() {
        stop()
        continuation.finish()
    }

    private func fail(_ message: String) {
        stop()
        continuation.finish(throwing: AppError.server(message))
    }
}
#endif
