import SwiftUI
import Domain

public struct CalendarState: Equatable, Sendable {
    public var month: LocalDate
    public var today: LocalDate
    public var days: [LocalDate: DaySummary] = [:]
    public var isLoading = false
    public var errorMessage: String?
    public var selected: LocalDate?

    public init(today: LocalDate) {
        self.today = today
        month = today.firstOfMonth
    }

    /// Celdas del mes empezando en lunes; nil = hueco antes del día 1.
    var cells: [LocalDate?] {
        let leading = Array(repeating: LocalDate?.none, count: month.isoWeekday - 1)
        return leading + (1...month.daysInMonth).map { LocalDate(year: month.year, month: month.month, day: $0) }
    }
}

public enum CalendarIntent: Sendable {
    case appeared
    case refreshed
    case previousMonth
    case nextMonth
    case daySelected(LocalDate?)
    case monthLoaded(LocalDate, Result<[LocalDate: DaySummary], AppError>)
}

public enum CalendarEvent: Sendable {}

public struct CalendarReducer: Reducer {
    let getMonth: GetMonthUseCase

    public init(getMonth: GetMonthUseCase) { self.getMonth = getMonth }

    public func reduce(_ state: inout CalendarState, _ intent: CalendarIntent) -> [Effect<CalendarIntent, CalendarEvent>] {
        switch intent {
        case .appeared, .refreshed:
            return load(&state)
        case .previousMonth:
            state.month = state.month.adding(months: -1).firstOfMonth
            state.days = [:]
            return load(&state)
        case .nextMonth:
            state.month = state.month.adding(months: 1).firstOfMonth
            state.days = [:]
            return load(&state)
        case .daySelected(let date):
            state.selected = date
            return []
        case .monthLoaded(let month, _) where month != state.month:
            return []
        case .monthLoaded(_, .success(let days)):
            state.isLoading = false
            state.days = days
            return []
        case .monthLoaded(_, .failure(let error)):
            state.isLoading = false
            if error != .unauthorized { state.errorMessage = error.userMessage }
            return []
        }
    }

    private func load(_ state: inout CalendarState) -> [Effect<CalendarIntent, CalendarEvent>] {
        state.isLoading = true
        state.errorMessage = nil
        let (month, getMonth) = (state.month, getMonth)
        return [.run(id: "month") { .monthLoaded(month, await capture { try await getMonth(month) }) }]
    }
}

// MARK: - Vista

struct CalendarScreen: View {
    @State private var store: Store<CalendarReducer>

    init(dependencies: AppDependencies) {
        _store = State(initialValue: Store(initial: CalendarState(today: dependencies.today()),
                                           reducer: CalendarReducer(getMonth: dependencies.getMonth)))
    }

    private var state: CalendarState { store.state }
    private let columns = Array(repeating: GridItem(.flexible(), spacing: 4), count: 7)

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    header
                    LazyVGrid(columns: columns, spacing: 4) {
                        ForEach(["L", "M", "M", "J", "V", "S", "D"].indices, id: \.self) { index in
                            Text(["L", "M", "M", "J", "V", "S", "D"][index])
                                .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                        }
                        ForEach(Array(state.cells.enumerated()), id: \.offset) { _, date in
                            if let date {
                                DayCell(date: date, summary: state.days[date], isToday: date == state.today)
                                    .onTapGesture { store.send(.daySelected(date)) }
                            } else {
                                Color.clear.frame(height: 52)
                            }
                        }
                    }
                    legend
                    if let message = state.errorMessage {
                        Label(message, systemImage: "wifi.exclamationmark").foregroundStyle(.red).font(.footnote)
                        Button("Reintentar") { store.send(.refreshed) }
                    }
                }
                .padding()
            }
            .refreshable { store.send(.refreshed) }
            .navigationTitle("Calendario")
            .navigationDestination(item: store.binding({ $0.selected }, send: CalendarIntent.daySelected)) { date in
                ReadOnlyDayView(date: date, summary: state.days[date])
            }
            .task { if state.days.isEmpty { store.send(.appeared) } }
        }
    }

    private var header: some View {
        HStack {
            Button { store.send(.previousMonth) } label: { Image(systemName: "chevron.left") }
                .accessibilityLabel("Mes anterior")
            Spacer()
            HStack(spacing: 8) {
                Text(Fmt.month(state.month)).font(.title3.bold())
                if state.isLoading { ProgressView().controlSize(.small) }
            }
            Spacer()
            Button { store.send(.nextMonth) } label: { Image(systemName: "chevron.right") }
                .accessibilityLabel("Mes siguiente")
        }
    }

    private var legend: some View {
        HStack(spacing: 16) {
            Label("Déficit", systemImage: "circle.fill").foregroundStyle(.green)
            Label("Superávit", systemImage: "circle.fill").foregroundStyle(.orange)
            Label("Sin métricas", systemImage: "circle.fill").foregroundStyle(.gray)
        }
        .font(.caption)
        .labelStyle(LegendLabelStyle())
    }
}

private struct LegendLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.icon.font(.system(size: 8))
            configuration.title.foregroundStyle(.secondary)
        }
    }
}

private struct DayCell: View {
    let date: LocalDate
    let summary: DaySummary?
    let isToday: Bool

    private var color: Color {
        switch summary?.balance.status {
        case .deficit: .green
        case .surplus: .orange
        case .neutral: .blue
        case .unknown, nil: .gray
        }
    }

    var body: some View {
        VStack(spacing: 2) {
            Text("\(date.day)")
                .font(.callout.weight(isToday ? .bold : .regular))
                .foregroundStyle(isToday ? Color.accentColor : .primary)
            if let summary, !summary.entries.isEmpty || summary.totals.net != 0 {
                Text(Fmt.kcal(summary.totals.net))
                    .font(.system(size: 10).monospacedDigit())
                    .foregroundStyle(color)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            } else {
                Text(" ").font(.system(size: 10))
            }
        }
        .frame(maxWidth: .infinity, minHeight: 52)
        .background(summary == nil ? Color.clear : color.opacity(0.1), in: RoundedRectangle(cornerRadius: 8))
        .overlay {
            if isToday { RoundedRectangle(cornerRadius: 8).stroke(Color.accentColor, lineWidth: 1.5) }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Fmt.longDate(date) + (summary.map { ", \(Fmt.kcal($0.totals.net)) kcal netas" } ?? ", sin datos"))
        .accessibilityAddTraits(.isButton)
    }
}

/// Detalle de solo lectura de un día del calendario.
struct ReadOnlyDayView: View {
    let date: LocalDate
    let summary: DaySummary?

    var body: some View {
        List {
            if let summary {
                Section { BalanceCard(day: summary) }
                if summary.totals.ingest > 0 {
                    Section("Macros") {
                        MacrosRow(protein: summary.totals.protein, carbs: summary.totals.carbs, fat: summary.totals.fat)
                    }
                }
                Section("Registros") {
                    if summary.entries.isEmpty { Text("Sin registros").foregroundStyle(.secondary) }
                    ForEach(summary.entries) { EntryRow(entry: $0) }
                }
            } else {
                ContentUnavailableView("Sin datos", systemImage: "calendar.badge.exclamationmark",
                                       description: Text("No hay registros ni métricas este día."))
            }
        }
        .navigationTitle(Fmt.longDate(date))
        .navigationBarTitleDisplayMode(.inline)
    }
}

extension LocalDate: @retroactive Identifiable {
    public var id: String { description }
}
