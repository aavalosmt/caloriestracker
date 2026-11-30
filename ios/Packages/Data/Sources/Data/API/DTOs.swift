import Foundation
import Domain

// Espejo exacto del JSON de server/src/http/serializers.js. Si la API cambia, solo se toca este archivo.

struct ErrorEnvelopeDTO: Decodable {
    struct Payload: Decodable {
        let code: String
        let message: String
        let details: [String]?
    }
    let error: Payload
}

struct UserDTO: Decodable, Sendable {
    let id: Int
    let email: String
}

struct AuthResponseDTO: Decodable, Sendable {
    let token: String
    let expiresAt: String
    let user: UserDTO
}

struct CredentialsDTO: Encodable {
    let email: String
    let password: String
}

struct PasswordChangeDTO: Encodable {
    let currentPassword: String
    let newPassword: String
}

struct ServingDTO: Decodable, Sendable {
    let amount: Double
    let unit: String
    let calories: Double?
    let protein: Double?
    let carbs: Double?
    let fat: Double?
}

struct NutrientsDTO: Decodable, Sendable {
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
}

struct EntryDTO: Decodable, Sendable {
    let id: Int
    let date: String
    let description: String
    let type: String
    let catalogItemId: Int?
    let serving: ServingDTO
    let quantity: Double
    let total: NutrientsDTO
}

/// Respuesta de POST /days/:date/entries/from-text.
struct EntriesResponseDTO: Decodable, Sendable {
    let entries: [EntryDTO]
}

/// Cuerpo de POST /days/:date/entries/from-text.
struct TextBodyDTO: Encodable {
    let text: String
}

struct MetricsDTO: Decodable, Sendable {
    let weight: Double?
    let height: Double?
    let age: Int?
    let sex: String?
    let activityLevel: Double?
    let estimatedRequirement: Double?
}

struct TotalsDTO: Decodable, Sendable {
    let ingest: Double
    let exercise: Double
    let net: Double
    let protein: Double
    let carbs: Double
    let fat: Double
}

struct BalanceDTO: Decodable, Sendable {
    let value: Double
    let status: String
}

struct DayDTO: Decodable, Sendable {
    let date: String
    let metrics: MetricsDTO?
    let entries: [EntryDTO]
    let totals: TotalsDTO
    let requirement: Double
    let balance: BalanceDTO
}

struct CatalogItemDTO: Decodable, Sendable {
    struct Serving: Decodable, Sendable {
        let amount: Double
        let unit: String
    }
    let id: Int
    let name: String
    let type: String
    let serving: Serving
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
}

/// Cuerpo de POST /days/:date/entries y PUT /entries/:id.
struct EntryBodyDTO: Encodable {
    let description: String
    let type: String
    let servingAmount: Double
    let servingUnit: String
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let quantity: Double

    init(_ draft: EntryDraft) {
        description = draft.description
        type = draft.kind.rawValue
        servingAmount = draft.servingAmount
        servingUnit = draft.servingUnit.rawValue
        calories = draft.perServing.calories
        protein = draft.perServing.protein
        carbs = draft.perServing.carbs
        fat = draft.perServing.fat
        quantity = draft.quantity
    }
}

/// Cuerpo de PUT /days/:date/metrics. Los campos vacíos se mandan como null.
struct MetricsBodyDTO: Encodable {
    let weight: Double?
    let height: Double?
    let age: Int?
    let sex: String?
    let activityLevel: Double?

    init(_ input: MetricsInput) {
        weight = input.weight
        height = input.height
        age = input.age
        sex = input.sex?.rawValue
        activityLevel = input.activityLevel
    }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(weight, forKey: .weight)
        try container.encode(height, forKey: .height)
        try container.encode(age, forKey: .age)
        try container.encode(sex, forKey: .sex)
        try container.encode(activityLevel, forKey: .activityLevel)
    }

    enum CodingKeys: String, CodingKey { case weight, height, age, sex, activityLevel }
}

// MARK: - DTO -> entidad

extension EntryDTO {
    func toDomain() throws -> LogEntry {
        guard let date = LocalDate(date) else { throw AppError.server("Fecha inválida en la respuesta") }
        return LogEntry(
            id: id,
            date: date,
            description: description,
            kind: EntryKind(rawValue: type) ?? .ingest,
            serving: Serving(
                amount: serving.amount,
                unit: ServingUnit(rawValue: serving.unit) ?? .portion,
                perServing: Nutrients(calories: serving.calories ?? 0, protein: serving.protein ?? 0,
                                      carbs: serving.carbs ?? 0, fat: serving.fat ?? 0)
            ),
            quantity: quantity,
            total: Nutrients(calories: total.calories, protein: total.protein, carbs: total.carbs, fat: total.fat),
            catalogItemId: catalogItemId
        )
    }
}

extension MetricsDTO {
    func toDomain() -> DayMetrics {
        DayMetrics(weight: weight, height: height, age: age, sex: sex.flatMap(Sex.init(rawValue:)),
                   activityLevel: activityLevel, estimatedRequirement: estimatedRequirement)
    }
}

extension DayDTO {
    func toDomain() throws -> DaySummary {
        guard let date = LocalDate(date) else { throw AppError.server("Fecha inválida en la respuesta") }
        let status: BalanceStatus = switch balance.status {
        case "deficit": .deficit
        case "superavit", "surplus": .surplus
        case "neutral": .neutral
        default: .unknown
        }
        return DaySummary(
            date: date,
            metrics: metrics?.toDomain(),
            entries: try entries.map { try $0.toDomain() },
            totals: DayTotals(ingest: totals.ingest, exercise: totals.exercise, net: totals.net,
                              protein: totals.protein, carbs: totals.carbs, fat: totals.fat),
            requirement: requirement,
            balance: Balance(value: balance.value, status: status)
        )
    }
}

extension CatalogItemDTO {
    func toDomain() -> CatalogItem {
        CatalogItem(
            id: id,
            name: name,
            kind: EntryKind(rawValue: type) ?? .ingest,
            serving: Domain.Serving(amount: serving.amount, unit: ServingUnit(rawValue: serving.unit) ?? .portion,
                             perServing: Nutrients(calories: calories, protein: protein, carbs: carbs, fat: fat))
        )
    }
}

extension AuthResponseDTO {
    func toStored() -> StoredSession {
        StoredSession(token: token, email: user.email, expiresAt: ISO8601.parse(expiresAt) ?? .distantFuture)
    }
}

enum ISO8601 {
    static func parse(_ string: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return withFraction.date(from: string) ?? ISO8601DateFormatter().date(from: string)
    }
}
