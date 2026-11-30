import SwiftUI
import Domain

public enum EntryFormMode: Equatable, Sendable {
    case create(LocalDate)
    case edit(LogEntry)
}

public enum EntryField: Sendable, Hashable {
    case servingAmount, calories, protein, carbs, fat, quantity
}

public struct EntryFormState: Equatable, Sendable {
    public var mode: EntryFormMode
    public var description = ""
    public var kind: EntryKind = .ingest
    public var unit: ServingUnit = .grams
    public var fields: [EntryField: String] = [.servingAmount: "100"]
    public var catalogItemId: Int?
    public var suggestions: [CatalogItem] = []
    public var preview: Nutrients?
    public var isSaving = false
    public var errors: [String] = []

    public init(mode: EntryFormMode) {
        self.mode = mode
        if case .edit(let entry) = mode {
            fill(with: EntryDraft.from(entry))
            catalogItemId = entry.catalogItemId
        }
    }

    public var isEditing: Bool { if case .edit = mode { true } else { false } }

    public subscript(field: EntryField) -> String {
        get { fields[field] ?? "" }
        set { fields[field] = newValue }
    }

    /// Borrador con los textos convertidos a números. Los macros vacíos cuentan como 0.
    public var draft: EntryDraft {
        EntryDraft(
            description: description,
            kind: kind,
            servingAmount: Fmt.parse(self[.servingAmount]) ?? 0,
            servingUnit: unit,
            perServing: Nutrients(calories: Fmt.parse(self[.calories]) ?? 0,
                                  protein: Fmt.parse(self[.protein]) ?? 0,
                                  carbs: Fmt.parse(self[.carbs]) ?? 0,
                                  fat: Fmt.parse(self[.fat]) ?? 0),
            quantity: Fmt.parse(self[.quantity]) ?? 0
        )
    }

    mutating func fill(with draft: EntryDraft) {
        description = draft.description
        kind = draft.kind
        unit = draft.servingUnit
        fields = [
            .servingAmount: Fmt.field(draft.servingAmount),
            .calories: Fmt.field(draft.perServing.calories),
            .protein: draft.perServing.protein == 0 ? "" : Fmt.field(draft.perServing.protein),
            .carbs: draft.perServing.carbs == 0 ? "" : Fmt.field(draft.perServing.carbs),
            .fat: draft.perServing.fat == 0 ? "" : Fmt.field(draft.perServing.fat),
            .quantity: Fmt.field(draft.quantity)
        ]
    }
}

public enum EntryFormIntent: Sendable {
    case descriptionChanged(String)
    case suggestionsLoaded(Result<[CatalogItem], AppError>)
    case suggestionPicked(CatalogItem)
    /// Texto pegado con el JSON de un agente nutricional.
    case jsonPasted(String)
    case kindChanged(EntryKind)
    case unitChanged(ServingUnit)
    case fieldChanged(EntryField, String)
    case saveTapped
    case saved(Result<LogEntry, AppError>)
}

public enum EntryFormEvent: Sendable, Equatable {
    case focusQuantity
    case saved(String)
}

public struct EntryFormReducer: Reducer {
    let search: SearchCatalogUseCase
    let preview: PreviewEntryTotalsUseCase
    let add: AddEntryUseCase
    let update: UpdateEntryUseCase
    let parseJSON: ParseNutritionJSONUseCase
    var debounce: Duration = .milliseconds(300)

    public init(search: SearchCatalogUseCase, preview: PreviewEntryTotalsUseCase, add: AddEntryUseCase,
                update: UpdateEntryUseCase, parseJSON: ParseNutritionJSONUseCase = ParseNutritionJSONUseCase(),
                debounce: Duration = .milliseconds(300)) {
        self.search = search
        self.preview = preview
        self.add = add
        self.update = update
        self.parseJSON = parseJSON
        self.debounce = debounce
    }

    public func reduce(_ state: inout EntryFormState, _ intent: EntryFormIntent) -> [Effect<EntryFormIntent, EntryFormEvent>] {
        switch intent {
        case .descriptionChanged(let text):
            // El TextField reenvía su texto al perder el foco: si no cambió, no se busca de nuevo.
            guard text != state.description else { return [] }
            state.description = text
            state.catalogItemId = nil
            state.errors = []
            let query = text.trimmingCharacters(in: .whitespaces)
            guard !state.isEditing, query.count >= 2 else {
                state.suggestions = []
                return [.cancel("search")]
            }
            let (search, debounce) = (search, debounce)
            return [.run(id: "search") {
                do { try await Task.sleep(for: debounce) } catch { return nil } // cancelado por otra tecla
                return .suggestionsLoaded(await capture { try await search(query) })
            }]

        case .suggestionsLoaded(.success(let items)):
            state.suggestions = Array(items.prefix(8))
            return []
        case .suggestionsLoaded(.failure):
            state.suggestions = [] // la búsqueda es una ayuda: si falla, se escribe a mano
            return []

        case .suggestionPicked(let item):
            state.fill(with: .from(item))
            state.catalogItemId = item.id
            state.suggestions = []
            state.errors = []
            recompute(&state)
            return [.cancel("search"), .emit(.focusQuantity)]

        case .jsonPasted(let text):
            do {
                state.fill(with: try parseJSON(text))
            } catch {
                state.errors = [error.userMessage]
                return []
            }
            state.catalogItemId = nil
            state.suggestions = []
            state.errors = []
            recompute(&state)
            return [.cancel("search"), .emit(.focusQuantity)]

        case .kindChanged(let kind):
            state.kind = kind
            if kind == .exercise, state.unit == .grams { state.unit = .minutes }
            recompute(&state)
            return []
        case .unitChanged(let unit):
            state.unit = unit
            return []
        case .fieldChanged(let field, let text):
            state[field] = text
            state.errors = []
            recompute(&state)
            return []

        case .saveTapped:
            guard !state.isSaving else { return [] }
            let draft = state.draft
            do {
                try draft.validate()
            } catch {
                state.errors = error.userMessage.components(separatedBy: "\n")
                return []
            }
            state.isSaving = true
            state.errors = []
            switch state.mode {
            case .create(let date):
                let add = add
                return [.run { .saved(await capture { try await add(draft, on: date) }) }]
            case .edit(let entry):
                let (update, id) = (update, entry.id)
                return [.run { .saved(await capture { try await update(id: id, draft) }) }]
            }

        case .saved(.success(let entry)):
            state.isSaving = false
            let verb = state.isEditing ? "actualizado" : "registrado"
            return [.emit(.saved("\(entry.description) \(verb)"))]
        case .saved(.failure(let error)):
            state.isSaving = false
            if case .validation(let messages) = error { state.errors = messages } else { state.errors = [error.userMessage] }
            return []
        }
    }

    private func recompute(_ state: inout EntryFormState) {
        state.preview = preview(state.draft)
    }
}

// MARK: - Vista

struct EntryFormScreen: View {
    @State private var store: Store<EntryFormReducer>
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focus: EntryField?
    @FocusState private var descriptionFocused: Bool
    let onSaved: (String) -> Void

    init(dependencies: AppDependencies, mode: EntryFormMode, onSaved: @escaping (String) -> Void) {
        self.onSaved = onSaved
        var initial = EntryFormState(mode: mode)
        initial.preview = dependencies.previewTotals(initial.draft)
        _store = State(initialValue: Store(initial: initial, reducer: EntryFormReducer(
            search: dependencies.searchCatalog, preview: dependencies.previewTotals,
            add: dependencies.addEntry, update: dependencies.updateEntry
        )))
    }

    private var state: EntryFormState { store.state }

    private func field(_ field: EntryField) -> Binding<String> {
        store.binding({ $0[field] }, send: { .fieldChanged(field, $0) })
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Tipo", selection: store.binding({ $0.kind }, send: EntryFormIntent.kindChanged)) {
                        ForEach(EntryKind.allCases, id: \.self) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }

                Section {
                    TextField(state.kind == .ingest ? "¿Qué comiste?" : "¿Qué ejercicio hiciste?",
                              text: store.binding({ $0.description }, send: EntryFormIntent.descriptionChanged))
                        .focused($descriptionFocused)
                        .submitLabel(.next)
                        .onSubmit { focus = .quantity }
                    ForEach(state.suggestions) { item in
                        Button { store.send(.suggestionPicked(item)) } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(item.name).foregroundStyle(.primary)
                                    Text("\(Fmt.kcal(item.serving.perServing.calories)) kcal \(Fmt.serving(item.serving))")
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: "arrow.up.left").foregroundStyle(.secondary)
                            }
                        }
                    }
                } footer: {
                    if !state.isEditing && state.suggestions.isEmpty && state.catalogItemId == nil {
                        Text("Escribe para buscar en tu catálogo.")
                    }
                }

                if !state.isEditing {
                    Section {
                        // PasteButton lee el portapapeles sin el aviso de permiso de iOS.
                        PasteButton(payloadType: String.self) { strings in
                            let text = strings.joined(separator: "\n")
                            Task { @MainActor in store.send(.jsonPasted(text)) }
                        }
                        .buttonBorderShape(.capsule)
                        .labelStyle(.titleAndIcon)
                    } header: {
                        Text("JSON del agente nutricional")
                    } footer: {
                        Text(#"Copia el JSON (p. ej. {"nombre": "Pechuga de pollo", "gramos": 150, "calorias": 250, "proteina": 40}) y toca Pegar para llenar el formulario."#)
                    }
                }

                Section("Cantidad") {
                    HStack {
                        Text("Consumido")
                        Spacer()
                        TextField("0", text: field(.quantity))
                            .keyboardType(.decimalPad)
                            .multilineTextAlignment(.trailing)
                            .focused($focus, equals: .quantity)
                            .font(.title3.monospacedDigit().bold())
                            .frame(maxWidth: 120)
                        Text(state.unit.label).foregroundStyle(.secondary)
                    }
                    if let preview = state.preview {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("\(Fmt.kcal(preview.calories)) kcal")
                                .font(.title2.bold().monospacedDigit())
                                .contentTransition(.numericText())
                            if state.kind == .ingest {
                                MacrosRow(protein: preview.protein, carbs: preview.carbs, fat: preview.fat)
                            }
                        }
                        .animation(.default, value: preview)
                    }
                }

                Section {
                    NumberField(title: "Porción base", text: field(.servingAmount))
                        .focused($focus, equals: .servingAmount)
                    Picker("Unidad", selection: store.binding({ $0.unit }, send: EntryFormIntent.unitChanged)) {
                        ForEach(ServingUnit.allCases, id: \.self) { Text($0.label).tag($0) }
                    }
                    NumberField(title: "Calorías", text: field(.calories), unit: "kcal")
                        .focused($focus, equals: .calories)
                    if state.kind == .ingest {
                        NumberField(title: "Proteína", text: field(.protein), unit: "g").focused($focus, equals: .protein)
                        NumberField(title: "Carbohidratos", text: field(.carbs), unit: "g").focused($focus, equals: .carbs)
                        NumberField(title: "Grasa", text: field(.fat), unit: "g").focused($focus, equals: .fat)
                    }
                } header: {
                    Text("Valores por porción base")
                } footer: {
                    Text("Ejemplo: 130 kcal por 100 g. El total se calcula con la cantidad consumida.")
                }

                if !state.errors.isEmpty {
                    Section { ErrorList(messages: state.errors) }
                }
            }
            .navigationTitle(state.isEditing ? "Editar registro" : "Nuevo registro")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if state.isSaving {
                        ProgressView()
                    } else {
                        Button("Guardar") { store.send(.saveTapped) }.bold()
                    }
                }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Listo") { focus = nil; descriptionFocused = false }
                }
            }
            .interactiveDismissDisabled(state.isSaving)
            .task {
                // El foco solo se aplica cuando la hoja ya terminó de presentarse.
                try? await Task.sleep(for: .milliseconds(450))
                if state.isEditing { focus = .quantity } else { descriptionFocused = true }
            }
            .task {
                for await event in store.events() {
                    switch event {
                    case .focusQuantity:
                        descriptionFocused = false
                        focus = .quantity
                    case .saved(let message):
                        onSaved(message)
                        dismiss()
                    }
                }
            }
        }
    }
}
