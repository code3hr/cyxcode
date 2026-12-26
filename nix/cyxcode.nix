{
  lib,
  stdenvNoCC,
  callPackage,
  bun,
  cctools,
  darwin,
  sysctl,
  makeBinaryWrapper,
  models-dev,
  ripgrep,
  installShellFiles,
  versionCheckHook,
  writableTmpDirAsHomeHook,
  node_modules ? callPackage ./node-modules.nix { },
}:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "cyxcode";
  inherit (node_modules) version src;
  inherit node_modules;

  nativeBuildInputs = [
    bun
    installShellFiles
    makeBinaryWrapper
    models-dev
    writableTmpDirAsHomeHook
  ]
  # build.ts signs the program with codesign, which the build cannot reach
  ++ lib.optional stdenvNoCC.hostPlatform.isDarwin darwin.sigtool;

  configurePhase = ''
    runHook preConfigure

    cp -R ${finalAttrs.node_modules}/. .

    runHook postConfigure
  '';

  env.MODELS_DEV_API_JSON = "${models-dev}/dist/_api.json";
  env.CYXCODE_DISABLE_MODELS_FETCH = true;
  # codesign starts this one, and does not find it by itself
  env.CODESIGN_ALLOCATE = lib.optionalString stdenvNoCC.hostPlatform.isDarwin "${cctools}/bin/${cctools.targetPrefix}codesign_allocate";
  env.CYXCODE_VERSION = finalAttrs.version;
  env.CYXCODE_CHANNEL = "local";

  buildPhase = ''
    runHook preBuild

    cd ./packages/opencode
    bun --bun ./script/build.ts --single --skip-install
    bun --bun ./script/schema.ts schema.json

    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall

    # The web version, the dashboard and the skills are found next to the program
    mkdir -p $out/lib/cyxcode
    cp -R dist/cyxcode-*/bin/. $out/lib/cyxcode/
    install -Dm644 schema.json $out/share/cyxcode/schema.json

    makeWrapper $out/lib/cyxcode/cyxcode $out/bin/cyxcode \
      --prefix PATH : ${
        lib.makeBinPath (
          [
            ripgrep
          ]
          # bun runs sysctl to detect if dunning on rosetta2
          ++ lib.optional stdenvNoCC.hostPlatform.isDarwin sysctl
        )
      }

    runHook postInstall
  '';

  postInstall = lib.optionalString (stdenvNoCC.buildPlatform.canExecute stdenvNoCC.hostPlatform) ''
    # trick yargs into also generating zsh completions
    installShellCompletion --cmd cyxcode \
      --bash <($out/bin/cyxcode completion) \
      --zsh <(SHELL=/bin/zsh $out/bin/cyxcode completion)
  '';

  nativeInstallCheckInputs = [
    versionCheckHook
    writableTmpDirAsHomeHook
  ];
  doInstallCheck = true;
  versionCheckKeepEnvironment = [ "HOME" "CYXCODE_DISABLE_MODELS_FETCH" ];
  versionCheckProgramArg = "--version";

  passthru = {
    jsonschema = "${placeholder "out"}/share/cyxcode/schema.json";
  };

  meta = {
    description = "The open source coding agent";
    homepage = "https://cyxcode.cyxwiz.ai/";
    license = lib.licenses.mit;
    mainProgram = "cyxcode";
    inherit (node_modules.meta) platforms;
  };
})
