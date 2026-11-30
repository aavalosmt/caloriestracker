import SwiftUI
import Domain

/// Consumido, ejercicio, neto, requerido y déficit/superávit con los totales de la API.
struct BalanceCard: View {
    let day: DaySummary

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Netas").font(.caption).foregroundStyle(.secondary)
                    Text("\(Fmt.kcal(day.totals.net)) kcal")
                        .font(.system(.largeTitle, design: .rounded, weight: .bold))
                        .contentTransition(.numericText())
                }
                Spacer()
                BalanceBadge(balance: day.balance)
            }
            HStack {
                stat("Consumido", day.totals.ingest, systemImage: "fork.knife")
                Spacer()
                stat("Ejercicio", day.totals.exercise, systemImage: "figure.run")
                Spacer()
                stat("Requerido", day.requirement, systemImage: "target", placeholder: day.requirement <= 0)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func stat(_ title: String, _ value: Double, systemImage: String, placeholder: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                Image(systemName: systemImage)
                Text(title).lineLimit(1).fixedSize()
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            Text(placeholder ? "—" : Fmt.kcal(value)).font(.headline.monospacedDigit())
        }
    }
}

struct BalanceBadge: View {
    let balance: Balance

    var body: some View {
        switch balance.status {
        case .deficit: badge("Déficit \(Fmt.kcal(balance.value))", color: .green)
        case .surplus: badge("Superávit \(Fmt.kcal(balance.value))", color: .orange)
        case .neutral: badge("En equilibrio", color: .blue)
        case .unknown: badge("Sin métricas", color: .gray)
        }
    }

    private func badge(_ text: String, color: Color) -> some View {
        Text(text)
            .font(.subheadline.weight(.semibold))
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(color.opacity(0.15), in: Capsule())
            .foregroundStyle(color)
    }
}

struct MacrosRow: View {
    let protein: Double
    let carbs: Double
    let fat: Double

    var body: some View {
        HStack {
            macro("Proteína", protein, color: .pink)
            Spacer()
            macro("Carbohidratos", carbs, color: .yellow)
            Spacer()
            macro("Grasa", fat, color: .purple)
        }
        .accessibilityElement(children: .combine)
    }

    private func macro(_ title: String, _ grams: Double, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                Circle().fill(color).frame(width: 8, height: 8)
                Text(title).font(.caption).foregroundStyle(.secondary)
            }
            Text("\(Fmt.number(grams)) g").font(.headline.monospacedDigit())
        }
    }
}

struct EntryRow: View {
    let entry: LogEntry

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: entry.kind == .ingest ? "fork.knife" : "figure.run")
                .foregroundStyle(entry.kind == .ingest ? Color.accentColor : .green)
                .frame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.description).font(.body)
                Text(Fmt.quantity(entry.quantity, entry.serving.unit))
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Text("\(entry.kind == .exercise ? "−" : "")\(Fmt.kcal(entry.total.calories)) kcal")
                .font(.callout.monospacedDigit())
                .foregroundStyle(entry.kind == .exercise ? .green : .primary)
        }
        .contentShape(Rectangle())
    }
}

/// Mensaje breve en la parte de abajo que desaparece solo.
struct ToastModifier: ViewModifier {
    @Binding var message: String?

    func body(content: Content) -> some View {
        content.overlay(alignment: .bottom) {
            if let message {
                Text(message)
                    .font(.subheadline.weight(.medium))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.thinMaterial, in: Capsule())
                    .padding(.bottom, 24)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .task(id: message) {
                        try? await Task.sleep(for: .seconds(2.5))
                        withAnimation { self.message = nil }
                    }
                    .accessibilityAddTraits(.updatesFrequently)
            }
        }
        .animation(.spring(duration: 0.3), value: message)
    }
}

extension View {
    func toast(_ message: Binding<String?>) -> some View { modifier(ToastModifier(message: message)) }
}

/// Lista de mensajes de validación del servidor o del dominio.
struct ErrorList: View {
    let messages: [String]

    var body: some View {
        if !messages.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(messages, id: \.self) { message in
                    Label(message, systemImage: "exclamationmark.circle")
                }
            }
            .font(.footnote)
            .foregroundStyle(.red)
        }
    }
}

/// Campo numérico con etiqueta y unidad.
struct NumberField: View {
    let title: String
    @Binding var text: String
    var unit: String? = nil

    var body: some View {
        HStack {
            Text(title)
            Spacer()
            TextField("0", text: $text)
                .keyboardType(.decimalPad)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: 120)
            if let unit {
                Text(unit).foregroundStyle(.secondary)
            }
        }
    }
}
