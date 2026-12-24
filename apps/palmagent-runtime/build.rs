fn main() {
    #[cfg(feature = "task-stream")]
    tonic_prost_build::configure()
        .build_client(false)
        .compile_protos(
            &["../../packages/protocol/palmagent/tasks/v1/events.proto"],
            &["../../packages/protocol"],
        )
        .expect("compile Task stream contract");
    for (name, fallback) in [
        ("PALMAGENT_PRODUCT_VERSION", "0.0.0"),
        ("PALMAGENT_SOURCE_COMMIT", "development"),
    ] {
        println!("cargo:rerun-if-env-changed={name}");
        println!(
            "cargo:rustc-env={name}={}",
            std::env::var(name).unwrap_or_else(|_| fallback.into())
        );
    }
}
