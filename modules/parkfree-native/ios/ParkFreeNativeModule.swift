import ExpoModulesCore

/// What the app needs from iOS that no package offers. See src/services/native.ts.
public class ParkFreeNativeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ParkFreeNative")

    AsyncFunction("readText") { (photo: URL) -> [[String: Any]] in
      try SignReader.text(at: photo).map { line in
        ["text": line.text, "x": line.box.minX, "y": line.box.minY, "width": line.box.width, "height": line.box.height]
      }
    }

    AsyncFunction("readPixels") { (photo: URL, longSide: Int) -> Data in
      try SignReader.pixels(at: photo, longSide: longSide)
    }
  }
}
