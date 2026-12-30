import ExpoModulesCore

/// What the app needs from iOS that no package offers. See src/services/native.ts.
public class ParkFreeNativeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ParkFreeNative")

    Function("isTestDevice") { () -> Bool in
      #if targetEnvironment(simulator)
      return true
      #else
      return false
      #endif
    }

    AsyncFunction("readText") { (photo: URL, longSide: Int, part: [Double]?) -> [[String: Any]] in
      try answer(SignReader.text(at: photo, longSide: longSide, part: part.map(SignReader.Part.init)))
    }

    AsyncFunction("readPicture") { (grey: Data, width: Int) -> [[String: Any]] in
      try answer(SignReader.text(on: grey, width: width))
    }

    AsyncFunction("readPixels") { (photo: URL, longSide: Int, part: [Double]?) -> Data in
      try SignReader.pixels(at: photo, longSide: longSide, part: part.map(SignReader.Part.init))
    }

    AsyncFunction("cutOut") { (photo: URL, longSide: Int, part: [Double], light: Double) -> String in
      try SignReader.cutOut(of: photo, longSide: longSide, part: SignReader.Part(part), light: light)
    }
  }
}

private func answer(_ lines: [SignReader.Line]) -> [[String: Any]] {
  lines.map { ["text": $0.text, "place": $0.place] }
}
