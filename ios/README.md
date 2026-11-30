# Calorías Tracker iOS

App nativa en SwiftUI que consume la API de `server/` (`/api/v1`). Clean Architecture + flujo unidireccional (MVI).

## Estructura

```
ios/
  CaloriasTracker.xcodeproj   proyecto (solo la raíz de composición)
  CaloriasTracker/App/        @main, CompositionRoot, DemoData (solo Debug)
  Config/                     Shared/Debug/Release.xcconfig + Info.plist (API_BASE_URL)
  Packages/
    Domain/                   entidades, protocolos de repositorio, casos de uso, AppError (sin dependencias)
    Data/                     APIClient, DTOs, Keychain, repositorios HTTP (depende de Domain)
    Presentation/             Store/Reducer/Effect + pantallas (depende solo de Domain)
```

Domain, Data y Presentation son paquetes Swift locales, así el compilador impide que Presentation importe Data o que Domain importe SwiftUI.

## Correr

1. Abre `CaloriasTracker.xcodeproj` en Xcode.
2. En *Signing & Capabilities* elige tu Team (o pon `DEVELOPMENT_TEAM` en `Config/Shared.xcconfig`).
3. Elige tu iPhone o un simulador y dale Run. Inicia sesión con tu cuenta de la API.

Debug y Release apuntan a Railway. Para usar tu servidor local crea `Config/Local.xcconfig` con
`API_BASE_URL = http:/$()/localhost:3000` (en un iPhone físico usa la IP de tu Mac).

**Modo demo** (sin servidor, datos en memoria): en el esquema, *Edit Scheme > Run > Arguments*, activa `-demo`.

## Pruebas

En Xcode, ⌘U corre DomainTests, DataTests y PresentationTests. Desde la terminal:

```bash
cd Packages/Domain && swift test
cd Packages/Data && swift test
cd Packages/Presentation && xcodebuild test -scheme Presentation -destination 'platform=iOS Simulator,name=iPhone 15 Pro'
```
