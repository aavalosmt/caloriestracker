import Foundation

public enum EntryKind: String, Sendable, CaseIterable {
    case ingest
    case exercise
}

/// Unidades que acepta la API (`SERVING_UNITS` en el servidor).
public enum ServingUnit: String, Sendable, CaseIterable {
    case grams = "g"
    case milliliters = "ml"
    case piece = "pieza"
    case portion = "porción"
    case minutes = "min"
}

/// Calorías y macros, ya sea por porción base o como total de un registro.
public struct Nutrients: Equatable, Sendable {
    public var calories: Double
    public var protein: Double
    public var carbs: Double
    public var fat: Double

    public init(calories: Double, protein: Double = 0, carbs: Double = 0, fat: Double = 0) {
        self.calories = calories
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
    }

    public static let zero = Nutrients(calories: 0)
}

/// Porción base: "130 kcal por 100 g".
public struct Serving: Equatable, Sendable {
    public var amount: Double
    public var unit: ServingUnit
    public var perServing: Nutrients

    public init(amount: Double, unit: ServingUnit, perServing: Nutrients) {
        self.amount = amount
        self.unit = unit
        self.perServing = perServing
    }
}

public struct LogEntry: Identifiable, Equatable, Sendable {
    public let id: Int
    public var date: LocalDate
    public var description: String
    public var kind: EntryKind
    public var serving: Serving
    public var quantity: Double
    public var total: Nutrients
    public var catalogItemId: Int?

    public init(id: Int, date: LocalDate, description: String, kind: EntryKind, serving: Serving,
                quantity: Double, total: Nutrients, catalogItemId: Int? = nil) {
        self.id = id
        self.date = date
        self.description = description
        self.kind = kind
        self.serving = serving
        self.quantity = quantity
        self.total = total
        self.catalogItemId = catalogItemId
    }
}

public enum Sex: String, Sendable, CaseIterable {
    case male
    case female
}

public struct DayMetrics: Equatable, Sendable {
    public var weight: Double?
    public var height: Double?
    public var age: Int?
    public var sex: Sex?
    public var activityLevel: Double?
    public var estimatedRequirement: Double?

    public init(weight: Double? = nil, height: Double? = nil, age: Int? = nil, sex: Sex? = nil,
                activityLevel: Double? = nil, estimatedRequirement: Double? = nil) {
        self.weight = weight
        self.height = height
        self.age = age
        self.sex = sex
        self.activityLevel = activityLevel
        self.estimatedRequirement = estimatedRequirement
    }
}

public struct DayTotals: Equatable, Sendable {
    public var ingest: Double
    public var exercise: Double
    public var net: Double
    public var protein: Double
    public var carbs: Double
    public var fat: Double

    public init(ingest: Double, exercise: Double, net: Double, protein: Double, carbs: Double, fat: Double) {
        self.ingest = ingest
        self.exercise = exercise
        self.net = net
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
    }

    public static let zero = DayTotals(ingest: 0, exercise: 0, net: 0, protein: 0, carbs: 0, fat: 0)
}

public enum BalanceStatus: Sendable, Equatable {
    case deficit
    case surplus
    case neutral
    case unknown
}

public struct Balance: Equatable, Sendable {
    public var value: Double
    public var status: BalanceStatus

    public init(value: Double, status: BalanceStatus) {
        self.value = value
        self.status = status
    }
}

/// Resumen de un día tal como lo calcula el servidor.
public struct DaySummary: Equatable, Sendable {
    public var date: LocalDate
    public var metrics: DayMetrics?
    public var entries: [LogEntry]
    public var totals: DayTotals
    public var requirement: Double
    public var balance: Balance

    public init(date: LocalDate, metrics: DayMetrics?, entries: [LogEntry], totals: DayTotals,
                requirement: Double, balance: Balance) {
        self.date = date
        self.metrics = metrics
        self.entries = entries
        self.totals = totals
        self.requirement = requirement
        self.balance = balance
    }

    public static func empty(_ date: LocalDate) -> DaySummary {
        DaySummary(date: date, metrics: nil, entries: [], totals: .zero, requirement: 0,
                   balance: Balance(value: 0, status: .unknown))
    }
}

public struct CatalogItem: Identifiable, Equatable, Sendable {
    public let id: Int
    public var name: String
    public var kind: EntryKind
    public var serving: Serving

    public init(id: Int, name: String, kind: EntryKind, serving: Serving) {
        self.id = id
        self.name = name
        self.kind = kind
        self.serving = serving
    }
}

/// Sesión visible para la app. El token nunca sale de la capa Data.
public struct Session: Equatable, Sendable {
    public var email: String
    public var expiresAt: Date

    public init(email: String, expiresAt: Date) {
        self.email = email
        self.expiresAt = expiresAt
    }
}
