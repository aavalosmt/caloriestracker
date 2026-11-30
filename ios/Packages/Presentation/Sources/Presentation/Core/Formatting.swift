import Foundation
import Domain

/// Formatos de números y fechas en español.
enum Fmt {
    static let locale = Locale(identifier: "es_MX")

    /// "1,972"
    static func kcal(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0)).locale(locale))
    }

    /// "2.7" / "130" (hasta un decimal)
    static func number(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...1)).locale(locale))
    }

    /// Para prellenar campos de texto: sin separador de miles, punto decimal.
    static func field(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...2)).grouping(.never).locale(Locale(identifier: "en_US_POSIX")))
    }

    static func field(_ value: Double?) -> String { value.map { field($0) } ?? "" }

    /// "120 g", "2 pieza", "1.5" (porción genérica)
    static func quantity(_ quantity: Double, _ unit: ServingUnit) -> String {
        unit == .portion ? number(quantity) : "\(number(quantity)) \(unit.rawValue)"
    }

    /// "por 100 g", "por porción"
    static func serving(_ serving: Serving) -> String {
        serving.unit == .portion && serving.amount == 1 ? "por porción" : "por \(number(serving.amount)) \(serving.unit.rawValue)"
    }

    /// Acepta "1,5" y "1.5". Vacío o inválido regresa nil.
    static func parse(_ text: String) -> Double? {
        let cleaned = text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
        guard !cleaned.isEmpty, let value = Double(cleaned), value.isFinite else { return nil }
        return value
    }

    private static let utc = TimeZone(identifier: "UTC")!

    private static func date(_ date: LocalDate) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = utc
        return calendar.date(from: DateComponents(year: date.year, month: date.month, day: date.day, hour: 12))!
    }

    private static func formatter(_ template: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.timeZone = utc
        formatter.setLocalizedDateFormatFromTemplate(template)
        return formatter
    }

    private static let longDay = formatter("EEEEdMMMM")
    private static let monthYear = formatter("MMMMyyyy")

    /// "domingo, 29 de noviembre"
    static func longDate(_ value: LocalDate) -> String { longDay.string(from: date(value)).capitalizedFirst }

    /// "Noviembre de 2026"
    static func month(_ value: LocalDate) -> String { monthYear.string(from: date(value)).capitalizedFirst }

    static func relativeDay(_ value: LocalDate, today: LocalDate) -> String {
        switch value {
        case today: "Hoy"
        case today.adding(days: -1): "Ayer"
        case today.adding(days: 1): "Mañana"
        default: longDate(value)
        }
    }
}

extension String {
    var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}

extension ServingUnit {
    var label: String {
        switch self {
        case .grams: "g"
        case .milliliters: "ml"
        case .piece: "pieza"
        case .portion: "porción"
        case .minutes: "min"
        }
    }
}

extension EntryKind {
    var label: String { self == .ingest ? "Comida" : "Ejercicio" }
}
