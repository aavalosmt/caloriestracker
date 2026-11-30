import Foundation

/// Convierte el JSON de un agente nutricional externo en un borrador de registro.
/// Misma lógica que "Pegar JSON del agente nutricional" en el escritorio (day_details.ejs):
/// acepta llaves en español o inglés y, si trae gramos, las calorías corresponden a esa porción,
/// que se usa como porción base y como cantidad.
///
/// Ejemplo: {"nombre": "Pechuga de pollo", "gramos": 150, "calorias": 250, "proteina": 40, "carbohidratos": 0, "grasa": 8}
public struct ParseNutritionJSONUseCase: Sendable {
    public init() {}

    public func callAsFunction(_ text: String) throws(AppError) -> EntryDraft {
        guard let object = Self.jsonObject(in: text) else {
            throw .validation(["JSON inválido: no se encontró un objeto { … }."])
        }

        guard let description = Self.pick(object, ["description", "descripcion", "descripción", "name", "nombre", "alimento", "comida"])
            .map({ "\($0)".trimmingCharacters(in: .whitespacesAndNewlines) }), !description.isEmpty
        else { throw .validation(["JSON inválido: falta el nombre/descripción del alimento."]) }

        guard let rawCalories = Self.pick(object, ["calories", "calorias", "calorías", "kcal"]) else {
            throw .validation(["JSON inválido: falta el valor de calorías."])
        }

        var kind = EntryKind.ingest
        if let rawType = Self.pick(object, ["type", "tipo"]) as? String,
           ["exercise", "ejercicio", "gasto"].contains(rawType.trimmingCharacters(in: .whitespaces).lowercased()) {
            kind = .exercise
        }

        // Las calorías del JSON corresponden a la porción descrita: esa es la porción base.
        let grams = Self.pick(object, ["grams", "gramos", "gramaje", "peso", "porcion", "porción", "servingAmount"])
        let servingAmount = grams.map { Self.number($0).flatMap { $0 > 0 ? $0 : nil } ?? 1 } ?? 1
        let servingUnit: ServingUnit
        if grams != nil {
            let unit = Self.pick(object, ["servingUnit", "unidad", "unit"]) as? String
            servingUnit = unit.flatMap { ServingUnit(rawValue: $0.trimmingCharacters(in: .whitespaces).lowercased()) } ?? .grams
        } else {
            servingUnit = .portion
        }

        let quantity = Self.pick(object, ["quantity", "cantidad"]).flatMap(Self.number).flatMap { $0 > 0 ? $0 : nil } ?? servingAmount
        let macro = { (keys: [String]) in Self.pick(object, keys).flatMap(Self.number) ?? 0 }

        return EntryDraft(
            description: description,
            kind: kind,
            servingAmount: servingAmount,
            servingUnit: servingUnit,
            perServing: Nutrients(
                calories: Self.number(rawCalories) ?? 0,
                protein: macro(["protein", "proteina", "proteína", "proteinas", "proteínas"]),
                carbs: macro(["carbs", "carbohidratos", "carbohidrato"]),
                fat: macro(["fat", "grasa", "grasas"])
            ),
            quantity: quantity
        )
    }

    /// Busca el objeto JSON dentro del texto: tolera bloques ```json … ``` y texto alrededor,
    /// como suelen responder los agentes. Si es un arreglo, toma el primer elemento.
    static func jsonObject(in text: String) -> [String: Any]? {
        let candidates: [Substring] = {
            var list: [Substring] = [Substring(text)]
            if let start = text.firstIndex(of: "{"), let end = text.lastIndex(of: "}"), start < end {
                list.append(text[start...end])
            }
            return list
        }()
        for candidate in candidates {
            guard let data = candidate.data(using: .utf8),
                  let value = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
            else { continue }
            if let object = value as? [String: Any] { return object }
            if let first = (value as? [Any])?.first as? [String: Any] { return first }
        }
        return nil
    }

    /// Primer valor no vacío entre varias llaves posibles (sin distinguir mayúsculas).
    static func pick(_ object: [String: Any], _ keys: [String]) -> Any? {
        let lowered = Dictionary(object.map { ($0.key.lowercased(), $0.value) }, uniquingKeysWith: { first, _ in first })
        for key in keys {
            guard let value = object[key] ?? lowered[key.lowercased()] else { continue }
            if value is NSNull { continue }
            if let string = value as? String, string.trimmingCharacters(in: .whitespaces).isEmpty { continue }
            return value
        }
        return nil
    }

    /// Número desde JSON: acepta 150, 150.5, "150" o "150,5".
    static func number(_ value: Any) -> Double? {
        if let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() {
            let double = number.doubleValue
            return double.isFinite ? double : nil
        }
        if let string = value as? String {
            let cleaned = string.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
            return Double(cleaned).flatMap { $0.isFinite ? $0 : nil }
        }
        return nil
    }
}
