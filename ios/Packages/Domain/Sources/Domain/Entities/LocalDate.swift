import Foundation

/// Fecha de calendario sin zona horaria (año, mes, día). Se serializa como "YYYY-MM-DD".
public struct LocalDate: Hashable, Comparable, Sendable, CustomStringConvertible {
    public let year: Int
    public let month: Int
    public let day: Int

    public init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    /// Acepta solo "YYYY-MM-DD" con una fecha real (rechaza "2026-02-30").
    public init?(_ string: String) {
        let parts = string.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
              let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]),
              (1...12).contains(m), d >= 1, d <= LocalDate.daysIn(year: y, month: m)
        else { return nil }
        self.init(year: y, month: m, day: d)
    }

    /// La fecha local del dispositivo en `now`. Solo la llama la capa App: el dominio y los reducers no leen el reloj.
    public static func today(now: Date = Date(), calendar: Calendar = .current) -> LocalDate {
        let c = calendar.dateComponents([.year, .month, .day], from: now)
        return LocalDate(year: c.year!, month: c.month!, day: c.day!)
    }

    public var description: String {
        String(format: "%04d-%02d-%02d", year, month, day)
    }

    public static func < (lhs: LocalDate, rhs: LocalDate) -> Bool {
        (lhs.year, lhs.month, lhs.day) < (rhs.year, rhs.month, rhs.day)
    }

    // MARK: - Aritmética (calendario gregoriano en UTC para no depender de la zona del dispositivo)

    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()

    private var asDate: Date {
        LocalDate.utc.date(from: DateComponents(year: year, month: month, day: day))!
    }

    private init(utcDate: Date) {
        let c = LocalDate.utc.dateComponents([.year, .month, .day], from: utcDate)
        self.init(year: c.year!, month: c.month!, day: c.day!)
    }

    public func adding(days: Int) -> LocalDate {
        LocalDate(utcDate: LocalDate.utc.date(byAdding: .day, value: days, to: asDate)!)
    }

    public func adding(months: Int) -> LocalDate {
        LocalDate(utcDate: LocalDate.utc.date(byAdding: .month, value: months, to: asDate)!)
    }

    public var firstOfMonth: LocalDate { LocalDate(year: year, month: month, day: 1) }
    public var lastOfMonth: LocalDate { LocalDate(year: year, month: month, day: daysInMonth) }
    public var daysInMonth: Int { LocalDate.daysIn(year: year, month: month) }

    /// 1 = lunes ... 7 = domingo
    public var isoWeekday: Int {
        let weekday = LocalDate.utc.component(.weekday, from: asDate) // 1 = domingo
        return weekday == 1 ? 7 : weekday - 1
    }

    public static func daysIn(year: Int, month: Int) -> Int {
        switch month {
        case 1, 3, 5, 7, 8, 10, 12: return 31
        case 4, 6, 9, 11: return 30
        case 2: return (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 ? 29 : 28
        default: return 0
        }
    }
}
