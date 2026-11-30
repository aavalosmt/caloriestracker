import SwiftUI
import Domain

public struct DayState: Equatable, Sendable {
    public var date: LocalDate
    public var today: LocalDate
    public var day: DaySummary?
    public var isLoading = false
    public var errorMessage: String?

    public init(date: LocalDate, today: LocalDate) {
        self.date = date
        self.today = today
    }
}

public enum DayIntent: Sendable {
    case appeared
    case refreshed
    case previousDay
    case nextDay
    case goToToday(LocalDate)
    case deleteTapped(Int)
    case dayLoaded(LocalDate, Result<DaySummary, AppError>)
    case entryDeleted(Result<Void, AppError>)
}

public enum DayEvent: Sendable, Equatable {
    case toast(String)
}

public struct DayReducer: Reducer {
    let getDay: GetDayUseCase
    let deleteEntry: DeleteEntryUseCase

    public init(getDay: GetDayUseCase, deleteEntry: DeleteEntryUseCase) {
        self.getDay = getDay
        self.deleteEntry = deleteEntry
    }

    public func reduce(_ state: inout DayState, _ intent: DayIntent) -> [Effect<DayIntent, DayEvent>] {
        switch intent {
        case .appeared:
            return state.day == nil ? load(&state) : []
        case .refreshed:
            return load(&state)
        case .previousDay:
            state.date = state.date.adding(days: -1)
            state.day = nil
            return load(&state)
        case .nextDay:
            state.date = state.date.adding(days: 1)
            state.day = nil
            return load(&state)
        case .goToToday(let today):
            state.today = today
            guard state.date != today else { return [] }
            state.date = today
            state.day = nil
            return load(&state)

        case .dayLoaded(let date, _) where date != state.date:
            return [] // respuesta de un día que ya no se muestra
        case .dayLoaded(_, .success(let day)):
            state.isLoading = false
            state.errorMessage = nil
            state.day = day
            return []
        case .dayLoaded(_, .failure(let error)):
            state.isLoading = false
            if error != .unauthorized { state.errorMessage = error.userMessage }
            return []

        case .deleteTapped(let id):
            state.day?.entries.removeAll { $0.id == id } // optimista
            let deleteEntry = deleteEntry
            return [.run { .entryDeleted(await capture { try await deleteEntry(id) }) }]
        case .entryDeleted(.success):
            return [.emit(.toast("Registro eliminado"))] + load(&state) // totales nuevos del servidor
        case .entryDeleted(.failure(let error)):
            return [.emit(.toast(error.userMessage))] + load(&state)
        }
    }

    private func load(_ state: inout DayState) -> [Effect<DayIntent, DayEvent>] {
        state.isLoading = true
        state.errorMessage = nil
        let (date, getDay) = (state.date, getDay)
        return [.run(id: "load") { .dayLoaded(date, await capture { try await getDay(date) }) }]
    }
}

// MARK: - Vista

struct DayScreen: View {
    let dependencies: AppDependencies
    @State private var store: Store<DayReducer>
    @State private var sheet: DaySheet?
    @State private var toast: String?
    @Environment(\.scenePhase) private var scenePhase

    enum DaySheet: Identifiable {
        case newEntry
        case edit(LogEntry)
        case metrics
        case voice

        var id: String {
            switch self {
            case .newEntry: "new"
            case .edit(let entry): "edit-\(entry.id)"
            case .metrics: "metrics"
            case .voice: "voice"
            }
        }
    }

    init(dependencies: AppDependencies) {
        self.dependencies = dependencies
        let today = dependencies.today()
        _store = State(initialValue: Store(
            initial: DayState(date: today, today: today),
            reducer: DayReducer(getDay: dependencies.getDay, deleteEntry: dependencies.deleteEntry)
        ))
    }

    private var state: DayState { store.state }

    var body: some View {
        NavigationStack {
            List {
                if let day = state.day {
                    Section { BalanceCard(day: day) }
                    if day.totals.ingest > 0 {
                        Section("Macros") {
                            MacrosRow(protein: day.totals.protein, carbs: day.totals.carbs, fat: day.totals.fat)
                        }
                    }
                    Section("Registros") {
                        if day.entries.isEmpty {
                            Text("Sin registros. Toca + para agregar comida o ejercicio.")
                                .foregroundStyle(.secondary)
                        }
                        ForEach(day.entries) { entry in
                            Button { sheet = .edit(entry) } label: { EntryRow(entry: entry) }
                                .buttonStyle(.plain)
                                .swipeActions(edge: .trailing) {
                                    Button(role: .destructive) { store.send(.deleteTapped(entry.id)) } label: {
                                        Label("Borrar", systemImage: "trash")
                                    }
                                }
                                .swipeActions(edge: .leading) {
                                    Button { sheet = .edit(entry) } label: { Label("Editar", systemImage: "pencil") }
                                        .tint(.blue)
                                }
                        }
                    }
                } else if let message = state.errorMessage {
                    ContentUnavailableView {
                        Label("No se pudo cargar", systemImage: "wifi.exclamationmark")
                    } description: {
                        Text(message)
                    } actions: {
                        Button("Reintentar") { store.send(.refreshed) }
                    }
                    .listRowBackground(Color.clear)
                } else {
                    HStack { Spacer(); ProgressView(); Spacer() }
                        .listRowBackground(Color.clear)
                }
            }
            .listStyle(.insetGrouped)
            .refreshable { store.send(.refreshed) }
            .navigationTitle(Fmt.relativeDay(state.date, today: state.today))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { toolbar }
            .safeAreaInset(edge: .bottom) { dayPager }
        }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .newEntry:
                EntryFormScreen(dependencies: dependencies, mode: .create(state.date)) { saved in
                    store.send(.refreshed)
                    toast = saved
                }
            case .edit(let entry):
                EntryFormScreen(dependencies: dependencies, mode: .edit(entry)) { saved in
                    store.send(.refreshed)
                    toast = saved
                }
            case .voice:
                VoiceEntryScreen(dependencies: dependencies, date: state.date) { saved in
                    store.send(.refreshed)
                    toast = saved
                }
            case .metrics:
                MetricsScreen(dependencies: dependencies, date: state.date, current: state.day?.metrics) {
                    store.send(.refreshed)
                    toast = "Métricas guardadas"
                }
            }
        }
        .toast($toast)
        .task { store.send(.appeared) }
        .task {
            for await event in store.events() {
                switch event {
                case .toast(let message): toast = message
                }
            }
        }
        .onChange(of: scenePhase) { _, phase in
            // Al volver a la app un día después, "Hoy" debe ser el día nuevo.
            if phase == .active, state.today != dependencies.today() {
                store.send(.goToToday(dependencies.today()))
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button { sheet = .metrics } label: { Label("Métricas", systemImage: "figure.stand") }
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            Button { sheet = .voice } label: { Label("Registrar por voz", systemImage: "mic.fill") }
                .disabled(state.day == nil)
            Button { sheet = .newEntry } label: { Label("Agregar", systemImage: "plus") }
                .disabled(state.day == nil)
        }
    }

    private var dayPager: some View {
        HStack {
            Button { store.send(.previousDay) } label: { Label("Día anterior", systemImage: "chevron.left") }
            Spacer()
            if state.date != state.today {
                Button("Ir a hoy") { store.send(.goToToday(dependencies.today())) }
            } else {
                Text(Fmt.longDate(state.date)).font(.footnote).foregroundStyle(.secondary)
            }
            Spacer()
            Button { store.send(.nextDay) } label: { Label("Día siguiente", systemImage: "chevron.right") }
        }
        .labelStyle(.iconOnly)
        .padding(.horizontal, 20)
        .padding(.vertical, 10)
        .background(.bar)
    }
}
