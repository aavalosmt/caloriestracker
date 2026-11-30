import Testing
@testable import Domain

@Suite struct ParseNutritionJSONTests {
    let parse = ParseNutritionJSONUseCase()

    @Test func desktopExampleUsesGramsAsServingAndQuantity() throws {
        let draft = try parse(#"{"nombre": "Pechuga de pollo", "gramos": 150, "calorias": 250, "proteina": 40, "carbohidratos": 0, "grasa": 8}"#)
        #expect(draft.description == "Pechuga de pollo")
        #expect(draft.kind == .ingest)
        #expect(draft.servingAmount == 150)
        #expect(draft.servingUnit == .grams)
        #expect(draft.quantity == 150)
        #expect(draft.perServing == Nutrients(calories: 250, protein: 40, carbs: 0, fat: 8))
    }

    @Test func englishKeysStringsAndAccents() throws {
        let draft = try parse(#"{"name": "Leche", "grams": "250", "unit": "ml", "kcal": "150", "proteína": "8", "carbs": 12, "fat": 8, "quantity": 300}"#)
        #expect(draft.servingAmount == 250)
        #expect(draft.servingUnit == .milliliters)
        #expect(draft.quantity == 300)
        #expect(draft.perServing.protein == 8)
    }

    @Test func withoutGramsIsOnePortion() throws {
        let draft = try parse(#"{"alimento": "Tacos al pastor", "calorías": 450}"#)
        #expect(draft.servingAmount == 1)
        #expect(draft.servingUnit == .portion)
        #expect(draft.quantity == 1)
        #expect(draft.perServing.protein == 0)
    }

    @Test func exerciseType() throws {
        let draft = try parse(#"{"descripcion": "Correr", "tipo": "Ejercicio", "calorias": 300}"#)
        #expect(draft.kind == .exercise)
    }

    @Test func toleratesCodeFencesAndSurroundingText() throws {
        let text = """
        Aquí está el desglose:
        ```json
        {"nombre": "Arroz", "gramos": 120, "calorias": 156}
        ```
        """
        #expect(try parse(text).description == "Arroz")
    }

    @Test func arrayTakesFirstItem() throws {
        #expect(try parse(#"[{"nombre": "Huevo", "calorias": 72}]"#).description == "Huevo")
    }

    @Test func reportsMissingFields() {
        #expect(throws: AppError.validation(["JSON inválido: falta el valor de calorías."])) {
            try parse(#"{"nombre": "Arroz"}"#)
        }
        #expect(throws: AppError.validation(["JSON inválido: falta el nombre/descripción del alimento."])) {
            try parse(#"{"calorias": 100}"#)
        }
        #expect(throws: AppError.validation(["JSON inválido: no se encontró un objeto { … }."])) {
            try parse("hola")
        }
    }
}
