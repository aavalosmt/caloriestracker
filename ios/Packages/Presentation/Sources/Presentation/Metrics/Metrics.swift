import SwiftUI
import Domain

public struct MetricsState: Equatable, Sendable {
    public var date: LocalDate
    public var weight = ""
    public var height = ""
    public var age = ""
    public var sex: Sex?
    public var activityLevel: Double?
    public var estimatedRequirement: Double?
    public var isLoading = false
    public var isSaving = false
    public var errors: [String] = []

    public init(date: LocalDate, current: DayMetrics?) {
        self.date = date
        if let current { fill(with: current) }
    }

    mutating func fill(with metrics: DayMetrics) {
        weight = Fmt.field(metrics.weight)
        height = Fmt.field(metrics.height)
        age = metrics.age.map(String.init) ?? ""
        sex = metrics.sex
        activityLevel = metrics.activityLevel
        estimatedRequirement = metrics.estimatedRequirement
    }

    var hasValues: Bool { !weight.isEmpty || !height.isEmpty || !age.isEmpty || sex != nil || activityLevel != nil }

    var input: MetricsInput? {
        var errors: [String] = []
        func number(_ text: String, _ name: String) -> Double? {
            guard !text.isEmpty else { return nil }
            guard let value = Fmt.parse(text) else { errors.append("\(name) debe ser un número"); return nil }
            return value
        }
        let weight = number(weight, "El peso")
        let height = number(height, "La estatura")
        var age: Int?
        if !self.age.isEmpty {
            if let value = Int(self.age.trimmingCharacters(in: .whitespaces)) { age = value } else { errors.append("La edad debe ser un número entero") }
        }
        guard errors.isEmpty else { return nil }
        return MetricsInput(weight: weight, height: height, age: age, sex: sex, activityLevel: activityLevel)
    }
}

public enum MetricsField: Sendable { case weight, height, age }

public enum MetricsIntent: Sendable {
    case appeared
    case latestLoaded(Result<DayMetrics?, AppError>)
    case fieldChanged(MetricsField, String)
    case sexChanged(Sex?)
    case activityChanged(Double?)
    case saveTapped
    case saved(Result<DayMetrics?, AppError>)
}

public enum MetricsEvent: Sendable, Equatable { case saved }

public struct MetricsReducer: Reducer {
    let getLatest: GetLatestMetricsUseCase
    let save: SaveMetricsUseCase

    public init(getLatest: GetLatestMetricsUseCase, save: SaveMetricsUseCase) {
        self.getLatest = getLatest
        self.save = save
    }

    public func reduce(_ state: inout MetricsState, _ intent: MetricsIntent) -> [Effect<MetricsIntent, MetricsEvent>] {
        switch intent {
        case .appeared:
            guard !state.hasValues else { return [] } // el día ya tiene métricas
            state.isLoading = true
            let (date, getLatest) = (state.date, getLatest)
            return [.run { .latestLoaded(await capture { try await getLatest(onOrBefore: date) }) }]
        case .latestLoaded(.success(let latest)):
            state.isLoading = false
            if let latest, !state.hasValues {
                state.fill(with: latest)
                state.estimatedRequirement = nil // es de otro día; se recalcula al guardar
            }
            return []
        case .latestLoaded(.failure):
            state.isLoading = false
            return []

        case .fieldChanged(let field, let text):
            switch field {
            case .weight: state.weight = text
            case .height: state.height = text
            case .age: state.age = text
            }
            state.errors = []
            return []
        case .sexChanged(let sex):
            state.sex = sex
            return []
        case .activityChanged(let level):
            state.activityLevel = level
            return []

        case .saveTapped:
            guard !state.isSaving else { return [] }
            guard let input = state.input else {
                state.errors = ["Revisa los valores: deben ser números"]
                return []
            }
            state.isSaving = true
            state.errors = []
            let (date, save) = (state.date, save)
            return [.run { .saved(await capture { try await save(input, on: date) }) }]
        case .saved(.success(let metrics)):
            state.isSaving = false
            state.estimatedRequirement = metrics?.estimatedRequirement
            return [.emit(.saved)]
        case .saved(.failure(let error)):
            state.isSaving = false
            if case .validation(let messages) = error { state.errors = messages } else { state.errors = [error.userMessage] }
            return []
        }
    }
}

// MARK: - Vista

struct MetricsScreen: View {
    @State private var store: Store<MetricsReducer>
    @Environment(\.dismiss) private var dismiss
    let onSaved: () -> Void

    static let activityLevels: [(Double, String)] = [
        (1.2, "Sedentario"), (1.375, "Ligero"), (1.55, "Moderado"), (1.725, "Alto")
    ]

    init(dependencies: AppDependencies, date: LocalDate, current: DayMetrics?, onSaved: @escaping () -> Void) {
        self.onSaved = onSaved
        _store = State(initialValue: Store(
            initial: MetricsState(date: date, current: current),
            reducer: MetricsReducer(getLatest: dependencies.getLatestMetrics, save: dependencies.saveMetrics)
        ))
    }

    private var state: MetricsState { store.state }

    private func field(_ field: MetricsField, _ keyPath: KeyPath<MetricsState, String>) -> Binding<String> {
        store.binding({ $0[keyPath: keyPath] }, send: { .fieldChanged(field, $0) })
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    NumberField(title: "Peso", text: field(.weight, \.weight), unit: "kg")
                    NumberField(title: "Estatura", text: field(.height, \.height), unit: "cm")
                    HStack {
                        Text("Edad")
                        Spacer()
                        TextField("0", text: field(.age, \.age))
                            .keyboardType(.numberPad)
                            .multilineTextAlignment(.trailing)
                            .frame(maxWidth: 120)
                        Text("años").foregroundStyle(.secondary)
                    }
                    Picker("Sexo", selection: store.binding({ $0.sex }, send: MetricsIntent.sexChanged)) {
                        Text("—").tag(Sex?.none)
                        Text("Hombre").tag(Sex?.some(.male))
                        Text("Mujer").tag(Sex?.some(.female))
                    }
                    Picker("Actividad", selection: store.binding({ $0.activityLevel }, send: MetricsIntent.activityChanged)) {
                        Text("—").tag(Double?.none)
                        ForEach(Self.activityLevels, id: \.0) { level, label in
                            Text(label).tag(Double?.some(level))
                        }
                    }
                } header: {
                    Text(Fmt.longDate(state.date))
                } footer: {
                    if state.isLoading {
                        Text("Cargando tus últimas métricas…")
                    } else {
                        Text("Con peso, estatura, edad, sexo y actividad se calcula tu requerimiento diario.")
                    }
                }

                if let requirement = state.estimatedRequirement, requirement > 0 {
                    Section {
                        LabeledContent("Requerimiento estimado", value: "\(Fmt.kcal(requirement)) kcal")
                    }
                }
                if !state.errors.isEmpty {
                    Section { ErrorList(messages: state.errors) }
                }
            }
            .navigationTitle("Métricas")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    if state.isSaving { ProgressView() } else { Button("Guardar") { store.send(.saveTapped) }.bold() }
                }
            }
            .task { store.send(.appeared) }
            .task {
                for await event in store.events() {
                    switch event {
                    case .saved:
                        onSaved()
                        dismiss()
                    }
                }
            }
        }
    }
}
