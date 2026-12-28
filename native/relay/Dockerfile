# Builds the relay for the browsers: scripts/build-relay.sh. The context is `native`
FROM debian:trixie-slim AS build
# ring has some C
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends \
        binaryen build-essential ca-certificates clang curl llvm \
    && rm -rf /var/lib/apt/lists/*
ENV PATH=/root/.cargo/bin:$PATH
RUN curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.101.0 \
        --target wasm32-unknown-unknown
# Each one takes up to 1 GB of memory
ARG JOBS=3
ENV CARGO_BUILD_JOBS=$JOBS
# The same version as the library, in Cargo.toml
RUN cargo install wasm-bindgen-cli --version 0.2.131 --locked
COPY . /src
WORKDIR /src
# As small as it can be: it is downloaded in a network that already goes badly
ENV CARGO_PROFILE_RELEASE_OPT_LEVEL=z CARGO_PROFILE_RELEASE_LTO=fat CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 \
    CARGO_PROFILE_RELEASE_PANIC=abort CARGO_TARGET_DIR=/target CC_wasm32_unknown_unknown=clang \
    AR_wasm32_unknown_unknown=llvm-ar RUSTFLAGS='--cfg getrandom_backend="wasm_js"'
RUN --mount=type=cache,id=surco-relay,target=/target \
    --mount=type=cache,id=surco-relay-registry,target=/root/.cargo/registry \
    cargo build --release --locked --package surco-relay --target wasm32-unknown-unknown \
    && wasm-bindgen --target web --omit-default-module-path --out-name relay --out-dir /out \
        /target/wasm32-unknown-unknown/release/surco_relay.wasm \
    && wasm-opt -Oz --all-features --output /out/relay_bg.wasm /out/relay_bg.wasm

FROM scratch AS files
COPY --from=build /out /
