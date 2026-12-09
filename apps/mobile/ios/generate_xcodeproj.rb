#!/usr/bin/env ruby

require "fileutils"
require "json"
require "xcodeproj"

ROOT = File.expand_path(__dir__)
PROJECT_PATH = File.join(ROOT, "Claritas", "Claritas.xcodeproj")
IOS_SOURCE_ROOT = File.join(ROOT, "Claritas")
WATCH_SOURCE_ROOT = File.join(ROOT, "ClaritasWatch")
WIDGET_SOURCE_ROOT = File.join(ROOT, "ClaritasWidgets")
WATCH_WIDGET_SOURCE_ROOT = File.join(ROOT, "ClaritasWatchWidgets")

bundle_id = ENV.fetch("BUNDLE_ID", "com.eojgroup.claritas")
# A watchOS companion is embedded in the iOS app, so App Store validation
# requires its bundle identifier to be a child of the iOS app identifier.
# Do not permit an independently configured watch identifier: doing so can
# create an archive that installs locally but cannot be uploaded.
watch_bundle_id = "#{bundle_id}.watchkitapp"
# PRODUCT_BUNDLE_IDENTIFIER must be concrete in each target. Xcode does not
# reliably expand a project-level custom setting when validating an embedded
# Watch extension and sanitizes the unresolved token into a literal
# __CLARITAS-BUNDLE-IDENTIFIER__ prefix.
product_identifiers = {
  ios: bundle_id,
  widget: "#{bundle_id}.widgets",
  watch: watch_bundle_id,
  watch_widget: "#{watch_bundle_id}.widgets"
}.freeze
app_group_identifiers = {
  ios: "group.#{bundle_id}",
  watch: "group.#{bundle_id}.watch"
}.freeze
if ENV.key?("WATCH_BUNDLE_ID") && ENV.fetch("WATCH_BUNDLE_ID") != watch_bundle_id
  raise <<~MESSAGE
    WATCH_BUNDLE_ID must be #{watch_bundle_id.inspect} because the embedded
    watch app bundle identifier must be prefixed with the iOS app bundle identifier.
  MESSAGE
end
development_team = ENV.fetch("DEVELOPMENT_TEAM", "VTBJTFDTQY")
release_provisioning_profiles = JSON.parse(ENV.fetch("RELEASE_PROVISIONING_PROFILES_JSON", "{}"))
ios_deployment_target = ENV.fetch("IOS_DEPLOYMENT_TARGET", "16.0")
watchos_deployment_target = ENV.fetch("WATCHOS_DEPLOYMENT_TARGET", "10.0")
version_file = File.join(ROOT, "VERSION")
version_settings = if File.file?(version_file)
  File
    .readlines(version_file, chomp: true)
    .map do |line|
      key, value = line.split("=", 2)
      next if key.nil? || value.nil?
      [key.strip, value.strip]
    end
    .compact
    .to_h
else
  {}
end
marketing_version = ENV.fetch("MARKETING_VERSION", version_settings.fetch("MARKETING_VERSION", "1.0"))
build_number = ENV.fetch("BUILD_NUMBER", ENV.fetch("GITHUB_RUN_NUMBER", version_settings.fetch("BUILD_NUMBER", "1")))

FileUtils.rm_rf(PROJECT_PATH)
project = Xcodeproj::Project.new(PROJECT_PATH)
project.root_object.attributes["LastSwiftUpdateCheck"] = "1600"
project.root_object.attributes["LastUpgradeCheck"] = "1600"
# Keep every embedded product anchored to this single inherited setting. This
# ensures changing BUNDLE_ID updates the iOS container and its Watch content
# together, rather than allowing their identifiers to drift apart.
project.build_configurations.each do |configuration|
  configuration.build_settings["CLARITAS_BUNDLE_IDENTIFIER"] = bundle_id
  configuration.build_settings["REGISTER_APP_GROUPS"] = "YES"
end

ios_target = project.new_target(:application, "Claritas", :ios, ios_deployment_target)
watch_target = project.new_target(:application, "Claritas Watch App", :watchos, watchos_deployment_target)
widget_target = project.new_target(:app_extension, "Claritas Widgets", :ios, ios_deployment_target)
watch_widget_target = project.new_target(:app_extension, "Claritas Watch Widgets", :watchos, watchos_deployment_target)

# Swift modules autolink these frameworks. Removing xcodeproj's version-pinned
# framework references keeps the generated project portable across Xcode SDKs.
[ios_target, watch_target, widget_target, watch_widget_target].each do |target|
  target.frameworks_build_phase.files.each(&:remove_from_project)
end
project.frameworks_group.children.each(&:remove_from_project)

def configure_target(target, settings)
  target.build_configurations.each do |configuration|
    configuration.build_settings.merge!(settings)
  end
end

configure_target(
  ios_target,
  {
    "ASSETCATALOG_COMPILER_APPICON_NAME" => "AppIcon",
    "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME" => "AccentColor",
    "CLARITAS_IOS_BUNDLE_IDENTIFIER" => product_identifiers.fetch(:ios),
    "CLARITAS_WIDGET_APP_GROUP" => app_group_identifiers.fetch(:ios),
    "CODE_SIGN_ENTITLEMENTS" => "Claritas.entitlements",
    "CODE_SIGN_STYLE" => "Automatic",
    "CURRENT_PROJECT_VERSION" => build_number,
    "DEVELOPMENT_TEAM" => development_team,
    "GENERATE_INFOPLIST_FILE" => "NO",
    "INFOPLIST_FILE" => "Info.plist",
    "INFOPLIST_KEY_CFBundleDisplayName" => "Claritas",
    "INFOPLIST_KEY_LSApplicationCategoryType" => "public.app-category.news",
    "IPHONEOS_DEPLOYMENT_TARGET" => ios_deployment_target,
    "MARKETING_VERSION" => marketing_version,
    "PRODUCT_BUNDLE_IDENTIFIER" => product_identifiers.fetch(:ios),
    "SDKROOT" => "iphoneos",
    "SWIFT_VERSION" => "5.0",
    "TARGETED_DEVICE_FAMILY" => "1,2"
  }
)

def configure_release_signing(target, bundle_identifier, release_profiles)
  profile_name = release_profiles[bundle_identifier]
  return if profile_name.to_s.empty?
  release = target.build_configurations.find { |configuration| configuration.name == "Release" }
  raise "Missing Release configuration for #{target.name}" unless release
  release.build_settings["CODE_SIGN_STYLE"] = "Manual"
  release.build_settings["CODE_SIGN_IDENTITY"] = "Apple Distribution"
  release.build_settings["PROVISIONING_PROFILE_SPECIFIER"] = profile_name
end

ios_target.build_configurations.each do |configuration|
  configuration.build_settings["APNS_ENVIRONMENT"] = configuration.name == "Release" ? "production" : "development"
end

configure_target(
  widget_target,
  {
    "APPLICATION_EXTENSION_API_ONLY" => "YES",
    "CLARITAS_WIDGET_APP_GROUP" => app_group_identifiers.fetch(:ios),
    "CODE_SIGN_ENTITLEMENTS" => "../ClaritasWidgets/ClaritasWidgets.entitlements",
    "CODE_SIGN_STYLE" => "Automatic",
    "CURRENT_PROJECT_VERSION" => build_number,
    "DEVELOPMENT_TEAM" => development_team,
    "GENERATE_INFOPLIST_FILE" => "NO",
    "INFOPLIST_FILE" => "../ClaritasWidgets/Info.plist",
    "IPHONEOS_DEPLOYMENT_TARGET" => ios_deployment_target,
    "MARKETING_VERSION" => marketing_version,
    "PRODUCT_BUNDLE_IDENTIFIER" => product_identifiers.fetch(:widget),
    "SDKROOT" => "iphoneos",
    "SKIP_INSTALL" => "YES",
    "SWIFT_VERSION" => "5.0"
  }
)

configure_target(
  watch_widget_target,
  {
    "APPLICATION_EXTENSION_API_ONLY" => "YES",
    "CLARITAS_WATCH_WIDGET_APP_GROUP" => app_group_identifiers.fetch(:watch),
    "CODE_SIGN_ENTITLEMENTS" => "../ClaritasWatchWidgets/ClaritasWatchWidgets.entitlements",
    "CODE_SIGN_STYLE" => "Automatic",
    "CURRENT_PROJECT_VERSION" => build_number,
    "DEVELOPMENT_TEAM" => development_team,
    "GENERATE_INFOPLIST_FILE" => "NO",
    "INFOPLIST_FILE" => "../ClaritasWatchWidgets/Info.plist",
    "MARKETING_VERSION" => marketing_version,
    "PRODUCT_BUNDLE_IDENTIFIER" => product_identifiers.fetch(:watch_widget),
    "SDKROOT" => "watchos",
    "SKIP_INSTALL" => "YES",
    "SWIFT_VERSION" => "5.0",
    "TARGETED_DEVICE_FAMILY" => "4",
    "WATCHOS_DEPLOYMENT_TARGET" => watchos_deployment_target
  }
)

configure_target(
  watch_target,
  {
    "ASSETCATALOG_COMPILER_APPICON_NAME" => "AppIcon",
    "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME" => "AccentColor",
    "CLARITAS_IOS_BUNDLE_IDENTIFIER" => product_identifiers.fetch(:ios),
    "CLARITAS_WATCH_WIDGET_APP_GROUP" => app_group_identifiers.fetch(:watch),
    "CODE_SIGN_ENTITLEMENTS" => "../ClaritasWatch/ClaritasWatch.entitlements",
    "CODE_SIGN_STYLE" => "Automatic",
    "CURRENT_PROJECT_VERSION" => build_number,
    "DEVELOPMENT_TEAM" => development_team,
    "GENERATE_INFOPLIST_FILE" => "NO",
    "INFOPLIST_FILE" => "../ClaritasWatch/Info.plist",
    "INFOPLIST_KEY_CFBundleDisplayName" => "Claritas",
    "MARKETING_VERSION" => marketing_version,
    "PRODUCT_BUNDLE_IDENTIFIER" => product_identifiers.fetch(:watch),
    "SDKROOT" => "watchos",
    "SKIP_INSTALL" => "YES",
    "SWIFT_VERSION" => "5.0",
    "TARGETED_DEVICE_FAMILY" => "4",
    "WATCHOS_DEPLOYMENT_TARGET" => watchos_deployment_target
  }
)

# CI supplies App Store profile names only for distribution builds. Keep the
# checked-in project automatic for local development, and apply the manual
# Release overrides after the shared target settings so they cannot be reset.
configure_release_signing(ios_target, product_identifiers.fetch(:ios), release_provisioning_profiles)
configure_release_signing(widget_target, product_identifiers.fetch(:widget), release_provisioning_profiles)
configure_release_signing(watch_target, product_identifiers.fetch(:watch), release_provisioning_profiles)
configure_release_signing(watch_widget_target, product_identifiers.fetch(:watch_widget), release_provisioning_profiles)

root_group = project.main_group
ios_group = root_group.new_group("Claritas")
watch_group = root_group.new_group("ClaritasWatch", "../ClaritasWatch")
widget_group = root_group.new_group("ClaritasWidgets", "../ClaritasWidgets")
watch_widget_group = root_group.new_group("ClaritasWatchWidgets", "../ClaritasWatchWidgets")

def add_files(group, base_path, relative_paths)
  relative_paths.to_h do |relative_path|
    absolute_path = File.join(base_path, relative_path)
    raise "Missing file: #{absolute_path}" unless File.file?(absolute_path) || File.directory?(absolute_path)
    [relative_path, group.new_file(relative_path)]
  end
end

def write_app_scheme(project_path, target)
  schemes_dir = File.join(project_path, "xcshareddata", "xcschemes")
  FileUtils.mkdir_p(schemes_dir)
  scheme_path = File.join(schemes_dir, "#{target.name}.xcscheme")
  File.write(scheme_path, <<~XML)
    <?xml version="1.0" encoding="UTF-8"?>
    <Scheme
       LastUpgradeVersion = "1600"
       version = "1.7">
       <BuildAction
          parallelizeBuildables = "YES"
          buildImplicitDependencies = "YES"
          buildArchitectures = "Automatic">
          <BuildActionEntries>
             <BuildActionEntry
                buildForTesting = "YES"
                buildForRunning = "YES"
                buildForProfiling = "YES"
                buildForArchiving = "YES"
                buildForAnalyzing = "YES">
                <BuildableReference
                   BuildableIdentifier = "primary"
                   BlueprintIdentifier = "#{target.uuid}"
                   BuildableName = "#{target.product_reference.path}"
                   BlueprintName = "#{target.name}"
                   ReferencedContainer = "container:Claritas.xcodeproj">
                </BuildableReference>
             </BuildActionEntry>
          </BuildActionEntries>
       </BuildAction>
       <TestAction
          buildConfiguration = "Debug"
          selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
          selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
          shouldUseLaunchSchemeArgsEnv = "YES">
          <Testables>
          </Testables>
       </TestAction>
       <LaunchAction
          buildConfiguration = "Debug"
          selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
          selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
          launchStyle = "0"
          useCustomWorkingDirectory = "NO"
          ignoresPersistentStateOnLaunch = "NO"
          debugDocumentVersioning = "YES"
          debugServiceExtension = "internal"
          allowLocationSimulation = "YES">
          <BuildableProductRunnable
             runnableDebuggingMode = "0">
             <BuildableReference
                BuildableIdentifier = "primary"
                BlueprintIdentifier = "#{target.uuid}"
                BuildableName = "#{target.product_reference.path}"
                BlueprintName = "#{target.name}"
                ReferencedContainer = "container:Claritas.xcodeproj">
             </BuildableReference>
          </BuildableProductRunnable>
       </LaunchAction>
       <ProfileAction
          buildConfiguration = "Release"
          shouldUseLaunchSchemeArgsEnv = "YES"
          savedToolIdentifier = ""
          useCustomWorkingDirectory = "NO"
          debugDocumentVersioning = "YES">
          <BuildableProductRunnable
             runnableDebuggingMode = "0">
             <BuildableReference
                BuildableIdentifier = "primary"
                BlueprintIdentifier = "#{target.uuid}"
                BuildableName = "#{target.product_reference.path}"
                BlueprintName = "#{target.name}"
                ReferencedContainer = "container:Claritas.xcodeproj">
             </BuildableReference>
          </BuildableProductRunnable>
       </ProfileAction>
       <AnalyzeAction
          buildConfiguration = "Debug">
       </AnalyzeAction>
       <ArchiveAction
          buildConfiguration = "Release"
          revealArchiveInOrganizer = "YES">
       </ArchiveAction>
    </Scheme>
  XML
end

# One map renderer and lightweight Natural Earth outline for every Apple surface.
shared_group = project.main_group.new_group("Shared", "../Shared")
shared_refs = add_files(shared_group, File.join(ROOT, "Shared"), ["OverviewMap.swift", "OverviewLand.json"])
[ios_target, watch_target, widget_target, watch_widget_target].each do |target|
  target.source_build_phase.add_file_reference(shared_refs.fetch("OverviewMap.swift"))
  target.resources_build_phase.add_file_reference(shared_refs.fetch("OverviewLand.json"))
end

ios_swift_paths = Dir.chdir(IOS_SOURCE_ROOT) { Dir.glob("**/*.swift").sort }
ios_resource_paths = ["Assets.xcassets", "Config.plist", "Resources/WorldCountries.geojson"]
ios_refs = add_files(ios_group, IOS_SOURCE_ROOT, ios_swift_paths + ios_resource_paths + ["Info.plist"])

watch_swift_paths = Dir.chdir(WATCH_SOURCE_ROOT) { Dir.glob("**/*.swift").sort }
watch_resource_paths = ["Assets.xcassets", "Config.plist"]
watch_refs = add_files(watch_group, WATCH_SOURCE_ROOT, watch_swift_paths + watch_resource_paths + ["Info.plist", "ClaritasWatch.entitlements"])
widget_swift_paths = Dir.chdir(WIDGET_SOURCE_ROOT) { Dir.glob("**/*.swift").sort }
widget_refs = add_files(widget_group, WIDGET_SOURCE_ROOT, widget_swift_paths + ["Info.plist", "ClaritasWidgets.entitlements"])
watch_widget_swift_paths = Dir.chdir(WATCH_WIDGET_SOURCE_ROOT) { Dir.glob("**/*.swift").sort }
watch_widget_refs = add_files(watch_widget_group, WATCH_WIDGET_SOURCE_ROOT, watch_widget_swift_paths + ["Info.plist", "ClaritasWatchWidgets.entitlements"])

ios_swift_paths.each { |path| ios_target.source_build_phase.add_file_reference(ios_refs.fetch(path)) }
ios_resource_paths.each { |path| ios_target.resources_build_phase.add_file_reference(ios_refs.fetch(path)) }

watch_swift_paths.each { |path| watch_target.source_build_phase.add_file_reference(watch_refs.fetch(path)) }
["Models/Models.swift", "Models/OverviewMapPin.swift", "Services/APIClient.swift"].each do |path|
  watch_target.source_build_phase.add_file_reference(ios_refs.fetch(path))
end
watch_resource_paths.each { |path| watch_target.resources_build_phase.add_file_reference(watch_refs.fetch(path)) }
[widget_target, watch_widget_target].each do |target|
  target.source_build_phase.add_file_reference(ios_refs.fetch("Models/OverviewMapPin.swift"))
end
widget_swift_paths.each { |path| widget_target.source_build_phase.add_file_reference(widget_refs.fetch(path)) }
watch_widget_swift_paths.each { |path| watch_widget_target.source_build_phase.add_file_reference(watch_widget_refs.fetch(path)) }

ios_target.add_dependency(watch_target)
ios_target.add_dependency(widget_target)
watch_target.add_dependency(watch_widget_target)
embed_widgets = ios_target.new_copy_files_build_phase("Embed Foundation Extensions")
embed_widgets.dst_subfolder_spec = "13"
widget_product = embed_widgets.add_file_reference(widget_target.product_reference)
widget_product.settings = { "ATTRIBUTES" => ["RemoveHeadersOnCopy", "CodeSignOnCopy"] }

embed_watch_widgets = watch_target.new_copy_files_build_phase("Embed Watch Extensions")
embed_watch_widgets.dst_subfolder_spec = "13"
watch_widget_product = embed_watch_widgets.add_file_reference(watch_widget_target.product_reference)
watch_widget_product.settings = { "ATTRIBUTES" => ["RemoveHeadersOnCopy", "CodeSignOnCopy"] }

embed_watch = ios_target.new_copy_files_build_phase("Embed Watch Content")
embed_watch.dst_subfolder_spec = "16"
embed_watch.dst_path = "$(CONTENTS_FOLDER_PATH)/Watch"
watch_product = embed_watch.add_file_reference(watch_target.product_reference)
watch_product.settings = { "ATTRIBUTES" => ["RemoveHeadersOnCopy", "CodeSignOnCopy"] }

project.root_object.attributes["TargetAttributes"] = {
  ios_target.uuid => {
    "DevelopmentTeam" => development_team,
    "ProvisioningStyle" => release_provisioning_profiles.empty? ? "Automatic" : "Manual",
    "SystemCapabilities" => { "com.apple.Push" => { "enabled" => 1 } }
  },
  watch_target.uuid => {
    "DevelopmentTeam" => development_team,
    "ProvisioningStyle" => release_provisioning_profiles.empty? ? "Automatic" : "Manual"
  },
  widget_target.uuid => {
    "DevelopmentTeam" => development_team,
    "ProvisioningStyle" => release_provisioning_profiles.empty? ? "Automatic" : "Manual"
  },
  watch_widget_target.uuid => {
    "DevelopmentTeam" => development_team,
    "ProvisioningStyle" => release_provisioning_profiles.empty? ? "Automatic" : "Manual"
  }
}

project.save
write_app_scheme(PROJECT_PATH, ios_target)
puts "Generated #{PROJECT_PATH}"
puts "Universal iOS/iPadOS target: #{bundle_id}"
puts "watchOS target: #{watch_bundle_id}"
puts "Version: #{marketing_version} (#{build_number})"
