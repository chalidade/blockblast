# Adds ios/App/App/PrivacyInfo.xcprivacy to the App target's resources (no Xcode GUI needed).
require 'xcodeproj'
project_path = 'ios/App/App.xcodeproj'
project = Xcodeproj::Project.open(project_path)
target = project.targets.find { |t| t.name == 'App' } or abort('App target not found')
group = project.main_group.find_subpath('App', false) or abort('App group not found')
unless group.files.any? { |f| f.path == 'PrivacyInfo.xcprivacy' }
  ref = group.new_reference('PrivacyInfo.xcprivacy')
  target.resources_build_phase.add_file_reference(ref)
  project.save
  puts 'PrivacyInfo.xcprivacy added to App target'
else
  puts 'PrivacyInfo.xcprivacy already in project'
end
