Pod::Spec.new do |s|
  s.name           = 'ParkFreeNative'
  s.version        = '1.0.0'
  s.summary        = 'Reads parking signs on the phone'
  s.description    = 'Native code of the ParkFree app'
  s.license        = 'MIT'
  s.author         = 'ParkFree'
  s.homepage       = 'https://github.com/hmzou/parkfree'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/hmzou/parkfree.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
