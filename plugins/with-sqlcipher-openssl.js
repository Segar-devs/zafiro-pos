const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * expo-sqlite compila SQLCipher con OpenSSL, pero declara OpenSSL como
 * `compileOnly` y su AAR solo publica `libcrypto.so` bajo `prefab`, así que la
 * librería no llega al APK y la base falla con:
 *   dlopen failed: library "libcrypto.so" not found
 *
 * Este plugin añade a `android/app/build.gradle` una tarea que extrae las
 * librerías del AAR a `jniLibs` antes de empaquetar.
 */
const MARKER = 'sqlcipherOpenSSL';

const BLOCK = `
// SQLCipher necesita libcrypto.so en tiempo de ejecución; el AAR de OpenSSL
// solo la publica en prefab, así que se copia a jniLibs antes de empaquetar.
def sqlcipherEnabled = (findProperty('expo.sqlite.useSQLCipher') ?: "false") == "true"
if (sqlcipherEnabled) {
    configurations {
        ${MARKER}
    }
    dependencies {
        ${MARKER}("io.github.ronickg:openssl:3.3.2-1")
    }

    def openSSLJniDir = layout.buildDirectory.dir("sqlcipher-jni")
    def extractOpenSSLJni = tasks.register("extractOpenSSLJni", Copy) {
        from(zipTree(configurations.${MARKER}.singleFile)) {
            include "prefab/modules/crypto/libs/**/libcrypto.so"
            eachFile { details ->
                def segments = details.relativePath.segments
                def abi = segments[segments.length - 2].replace("android.", "")
                details.relativePath = new org.gradle.api.file.RelativePath(true, abi, details.name)
            }
            includeEmptyDirs = false
        }
        into(openSSLJniDir)
    }

    android.sourceSets.main.jniLibs.srcDirs += [openSSLJniDir.get().asFile]
    tasks.named("preBuild").configure { dependsOn(extractOpenSSLJni) }
}
`;

module.exports = function withSqlCipherOpenSSL(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      return cfg;
    }
    const contents = cfg.modResults.contents;
    if (contents.includes(MARKER)) {
      return cfg;
    }
    cfg.modResults.contents = contents.replace(
      /dependencies\s*\{/,
      (match) => `${BLOCK}\n${match}`,
    );
    return cfg;
  });
};
