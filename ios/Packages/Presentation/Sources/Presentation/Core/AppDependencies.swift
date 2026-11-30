import Foundation
import Domain

/// Todos los casos de uso que usan las pantallas. Lo arma la raíz de composición (App).
public struct AppDependencies: Sendable {
    public var login: LoginUseCase
    public var logout: LogoutUseCase
    public var observeSession: ObserveSessionUseCase
    public var changePassword: ChangePasswordUseCase
    public var getDay: GetDayUseCase
    public var getMonth: GetMonthUseCase
    public var saveMetrics: SaveMetricsUseCase
    public var getLatestMetrics: GetLatestMetricsUseCase
    public var addEntry: AddEntryUseCase
    public var updateEntry: UpdateEntryUseCase
    public var deleteEntry: DeleteEntryUseCase
    public var addEntriesFromText: AddEntriesFromTextUseCase
    public var speech: any SpeechTranscriber
    public var searchCatalog: SearchCatalogUseCase
    public var previewTotals: PreviewEntryTotalsUseCase
    /// El reloj vive aquí, fuera de los reducers.
    public var today: @Sendable () -> LocalDate

    public init(sessions: any SessionRepository, days: any DaysRepository, entries: any EntriesRepository,
                catalog: any CatalogRepository, speech: any SpeechTranscriber,
                today: @escaping @Sendable () -> LocalDate = { LocalDate.today() }) {
        login = LoginUseCase(sessions: sessions)
        logout = LogoutUseCase(sessions: sessions)
        observeSession = ObserveSessionUseCase(sessions: sessions)
        changePassword = ChangePasswordUseCase(sessions: sessions)
        getDay = GetDayUseCase(days: days)
        getMonth = GetMonthUseCase(days: days)
        saveMetrics = SaveMetricsUseCase(days: days)
        getLatestMetrics = GetLatestMetricsUseCase(days: days)
        addEntry = AddEntryUseCase(entries: entries)
        updateEntry = UpdateEntryUseCase(entries: entries)
        deleteEntry = DeleteEntryUseCase(entries: entries)
        addEntriesFromText = AddEntriesFromTextUseCase(entries: entries)
        self.speech = speech
        searchCatalog = SearchCatalogUseCase(catalog: catalog)
        previewTotals = PreviewEntryTotalsUseCase()
        self.today = today
    }
}
