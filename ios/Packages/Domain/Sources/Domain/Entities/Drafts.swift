import Foundation

/// Lo que se manda para crear o editar un registro: valores por porción base + cantidad consumida.
public struct EntryDraft: Equatable, Sendable {
    public var description: String
    public var kind: EntryKind
    public var servingAmount: Double
    public var servingUnit: ServingUnit
    public var perServing: Nutrients
    public var quantity: Double

    public init(description: String, kind: EntryKind, servingAmount: Double, servingUnit: ServingUnit,
                perServing: Nutrients, quantity: Double) {
        self.description = description
        self.kind = kind
        self.servingAmount = servingAmount
        self.servingUnit = servingUnit
        self.perServing = perServing
        self.quantity = quantity
    }

    /// Misma validación que `parseEntry` en el servidor.
    public func validate() throws(AppError) {
        var errors: [String] = []
        let name = description.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.isEmpty { errors.append("La descripción es requerida") }
        if name.count > 200 { errors.append("La descripción debe tener como máximo 200 caracteres") }
        if !(servingAmount > 0) { errors.append("La porción debe ser mayor que 0") }
        if !(quantity > 0) { errors.append("La cantidad debe ser mayor que 0") }
        if perServing.calories < 0 { errors.append("Las calorías no pueden ser negativas") }
        if kind == .ingest, perServing.protein < 0 || perServing.carbs < 0 || perServing.fat < 0 {
            errors.append("Los macros no pueden ser negativos")
        }
        let limit = 1e6
        if [servingAmount, quantity, perServing.calories, perServing.protein, perServing.carbs, perServing.fat]
            .contains(where: { $0 > limit || !$0.isFinite }) {
            errors.append("Hay un valor demasiado grande")
        }
        if !errors.isEmpty { throw .validation(errors) }
    }

    /// Igual que el servidor: el ejercicio no lleva macros.
    public var normalized: EntryDraft {
        var copy = self
        copy.description = description.trimmingCharacters(in: .whitespacesAndNewlines)
        if kind == .exercise {
            copy.perServing.protein = 0
            copy.perServing.carbs = 0
            copy.perServing.fat = 0
        }
        return copy
    }

    /// Prellena el formulario con un alimento del catálogo; la cantidad arranca en la porción base.
    public static func from(_ item: CatalogItem) -> EntryDraft {
        EntryDraft(description: item.name, kind: item.kind, servingAmount: item.serving.amount,
                   servingUnit: item.serving.unit, perServing: item.serving.perServing,
                   quantity: item.serving.amount)
    }

    /// Prellena el formulario para editar un registro existente.
    public static func from(_ entry: LogEntry) -> EntryDraft {
        EntryDraft(description: entry.description, kind: entry.kind, servingAmount: entry.serving.amount,
                   servingUnit: entry.serving.unit, perServing: entry.serving.perServing,
                   quantity: entry.quantity)
    }
}

/// Métricas físicas que se guardan para un día.
public struct MetricsInput: Equatable, Sendable {
    public var weight: Double?
    public var height: Double?
    public var age: Int?
    public var sex: Sex?
    public var activityLevel: Double?

    public init(weight: Double?, height: Double?, age: Int?, sex: Sex?, activityLevel: Double?) {
        self.weight = weight
        self.height = height
        self.age = age
        self.sex = sex
        self.activityLevel = activityLevel
    }

    /// Mismos límites que `parseMetrics` en el servidor.
    public func validate() throws(AppError) {
        var errors: [String] = []
        if let weight, !(weight > 0 && weight <= 500) { errors.append("El peso debe estar entre 0 y 500 kg") }
        if let height, !(height > 0 && height <= 300) { errors.append("La estatura debe estar entre 0 y 300 cm") }
        if let age, !(age > 0 && age <= 130) { errors.append("La edad debe estar entre 1 y 130 años") }
        if let activityLevel, !(1...2.5).contains(activityLevel) { errors.append("La actividad debe estar entre 1 y 2.5") }
        if !errors.isEmpty { throw .validation(errors) }
    }
}
