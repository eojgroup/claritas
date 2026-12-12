#!/usr/bin/env ruby
require "fileutils"
require "xcodeproj"

# An isolated UI-test runner rotates the actual simulator. It is never embedded
# in the production app or included in its signing/archive graph.
root = File.expand_path(ARGV.fetch(0))
FileUtils.mkdir_p(root)
FileUtils.cp(File.join(__dir__, "VisualReview", "MapOrientationTests.swift"), root)
path = File.join(root, "MapOrientationTests.xcodeproj")
project = Xcodeproj::Project.new(path)
target = project.new_target(:ui_test_bundle, "MapOrientationTests", :ios, "16.0")
target.frameworks_build_phase.files.each(&:remove_from_project)
project.frameworks_group.children.each(&:remove_from_project)
target.build_configurations.each do |configuration|
  configuration.build_settings.merge!({
    "PRODUCT_BUNDLE_IDENTIFIER" => "com.eojgroup.claritas.visualreview",
    "GENERATE_INFOPLIST_FILE" => "YES",
    "SWIFT_VERSION" => "5.0",
    "TARGETED_DEVICE_FAMILY" => "1,2",
    "CODE_SIGNING_ALLOWED" => "NO",
    "TEST_TARGET_NAME" => ""
  })
end
reference = project.main_group.new_file("MapOrientationTests.swift")
target.source_build_phase.add_file_reference(reference)
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(target)
scheme.add_test_target(target)
scheme.save_as(project.path, "MapOrientationTests", true)
puts path
