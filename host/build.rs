fn main() {
    println!("cargo:rerun-if-changed=lookup.proto");
    tonic_prost_build::configure()
        .build_server(false)
        .compile_protos(&["lookup.proto"], &["."])
        .unwrap();
}
