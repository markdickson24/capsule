Pod::Spec.new do |s|
  s.name           = 'ExpoStoryShare'
  s.version        = '1.0.0'
  s.summary        = 'Story sharing bridge for Capsule'
  s.description    = 'Hands a rendered card or sticker to Instagram, Snapchat or Messages.'
  s.author         = ''
  s.homepage       = 'https://github.com/markdickson24/capsule'
  s.platforms      = { :ios => '15.5' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'MessageUI'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,swift}"
end
