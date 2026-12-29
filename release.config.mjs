/**
 * semantic-release (.forgejo/workflows/main.yml): the version comes from the commits since the last one
 * (Conventional Commits). It publishes the images of the cluster (surco and surco-work, in registry.xuty.dev), the tag
 * and the release of Forgejo, with its notes. The tag reaches GitHub through the mirror, and
 * .github/workflows/main.yml publishes that version to npm (@litline/surco) and Docker Hub (xutyxd/surco).
 */
export default {
    branches: ['main'],
    plugins: [
        '@semantic-release/commit-analyzer',
        '@semantic-release/release-notes-generator',
        [
            '@semantic-release/exec',
            {
                // The image is pushed before the tag exists: if it fails there is no version anywhere
                prepareCmd: [
                    'node scripts/sync-version.mjs ${nextRelease.version} package.json src/package/package.json src/openapi/definition.json',
                    'npm run build',
                    // First: Flux only looks at the versions of the other one, and changes both
                    'sh scripts/push-work.sh ${nextRelease.version}',
                    'sh scripts/push-image.sh ${nextRelease.version}',
                ].join(' && '),
            },
        ],
        './scripts/forgejo-release.mjs',
    ],
};
