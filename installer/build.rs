//! RETIC_SETUP_PAYLOAD → the NSIS installer built by electron-builder, embedded in the exe
//! (scripts/build-setup.mjs sets it). Without it the build is a demo: the window and animation
//! run through, nothing is installed.

fn main() {
    println!("cargo::rustc-check-cfg=cfg(payload)");
    println!("cargo::rerun-if-env-changed=RETIC_SETUP_PAYLOAD");
    if let Some(path) = std::env::var_os("RETIC_SETUP_PAYLOAD").filter(|p| !p.is_empty()) {
        let path = std::path::PathBuf::from(path);
        assert!(path.is_file(), "RETIC_SETUP_PAYLOAD does not exist: {}", path.display());
        println!("cargo::rerun-if-changed={}", path.display());
        println!("cargo::rustc-cfg=payload");
        println!("cargo::rustc-env=RETIC_PAYLOAD={}", path.display());
    }

    // The app's version, from package.json.
    println!("cargo::rerun-if-changed=../package.json");
    let pkg = std::fs::read_to_string("../package.json").expect("read ../package.json");
    let version = pkg
        .split("\"version\"")
        .nth(1)
        .and_then(|rest| rest.split('"').nth(1))
        .expect("version in package.json");
    println!("cargo::rustc-env=RETIC_VERSION={version}");

    // A program with "setup" in its name and no manifest is treated as an installer needing admin
    // rights (UAC on launch). Retic installs per user: run as the invoking user.
    let windows = tauri_build::WindowsAttributes::new().app_manifest(include_str!("setup.manifest"));
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows)).expect("tauri-build");
}
