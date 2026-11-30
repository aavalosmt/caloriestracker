import SwiftUI
import Domain
import Data
import Presentation

@main
struct CaloriasTrackerApp: App {
    private let dependencies = CompositionRoot.make()

    var body: some Scene {
        WindowGroup {
            RootView(dependencies: dependencies)
        }
    }
}

/// Raíz de composición: el único lugar que conoce las tres capas y las conecta.
enum CompositionRoot {
    static func make() -> AppDependencies {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-demo") {
            return DemoData.dependencies()
        }
        #endif

        let data = DataLayer(baseURL: apiBaseURL)
        return AppDependencies(sessions: data.sessions, days: data.days, entries: data.entries, catalog: data.catalog,
                               speech: data.speech)
    }

    private static var apiBaseURL: URL {
        guard let value = Bundle.main.object(forInfoDictionaryKey: "API_BASE_URL") as? String,
              let url = URL(string: value), url.scheme != nil
        else { fatalError("API_BASE_URL no está configurada en Config/*.xcconfig") }
        return url
    }
}
