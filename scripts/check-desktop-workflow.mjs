import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflowPath = process.argv[2] ?? new URL("../.github/workflows/desktop-release.yml", import.meta.url);
const workflow = readFileSync(workflowPath, "utf8");
const publishCondition = "if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/desktop-v')";

// Check the workflow's indentation-scoped sections without adding a YAML dependency.
function section(text, name, indent) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `${" ".repeat(indent)}${name}:`);
  assert.notEqual(start, -1, `missing ${name} section`);
  const end = lines.findIndex((line, i) => i > start && line.trim() && !line.trimStart().startsWith("#") && line.search(/\S/) <= indent);
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

function items(text, indent) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith(`${" ".repeat(indent)}- `)) entries.push(line);
    else if (entries.length) entries[entries.length - 1] += `\n${line}`;
  }
  return entries;
}

function hasLine(text, line, message = `missing ${line}`) {
  assert(text.split(/\r?\n/).some((actual) => actual.trim() === line), message);
}

function hasProperty(text, indent, line) {
  assert(text.split(/\r?\n/).includes(`${" ".repeat(indent)}${line}`), `missing property ${line}`);
}

function oneItem(entries, line) {
  const matches = entries.filter((entry) => entry.split(/\r?\n/).some((actual) => actual.trim() === line));
  assert.equal(matches.length, 1, `expected exactly one item containing ${line}`);
  return matches[0];
}

const triggers = section(workflow, "on", 0);
const triggerNames = [...triggers.matchAll(/^  ([a-z_]+):$/gm)].map(([, name]) => name);
assert.deepEqual(triggerNames.sort(), ["pull_request", "push", "workflow_dispatch"]);
assert.equal(section(triggers, "push", 2).trim(), 'tags: ["desktop-v*"]');
assert.equal(section(triggers, "workflow_dispatch", 2).trim(), "");
const pullPaths = section(section(triggers, "pull_request", 2), "paths", 4);
assert.deepEqual(pullPaths.trim().split(/\r?\n/).map((line) => line.trim()), [
  '- ".github/workflows/desktop-release.yml"', '- "src-tauri/**"',
]);

const jobs = section(workflow, "jobs", 0);
assert.deepEqual([...jobs.matchAll(/^  ([a-z_]+):$/gm)].map(([, name]) => name).sort(), ["build", "publish"]);
const build = section(jobs, "build", 2);
const publish = section(jobs, "publish", 2);
const matrix = section(section(section(build, "strategy", 4), "matrix", 6), "include", 8);
const platforms = items(matrix, 10);
assert.equal(platforms.length, 2, "build both desktop platforms");
const mac = oneItem(platforms, "- os: macos-latest");
const windows = oneItem(platforms, "- os: windows-latest");
for (const line of ["target: universal-apple-darwin", "bundle: dmg", "artifact: fern-macos", "installer: src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg"]) hasLine(mac, line);
for (const line of ["target: x86_64-pc-windows-msvc", "bundle: nsis", "artifact: fern-windows", "installer: src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*-setup.exe"]) hasLine(windows, line);
hasProperty(build, 4, "runs-on: ${{ matrix.os }}");
hasProperty(section(workflow, "permissions", 0), 2, "contents: read");
assert(!/\bcontents: write\b/.test(build), "build must not have release write access");

const buildSteps = items(section(build, "steps", 4), 6);
const guard = oneItem(buildSteps, "- name: Check desktop tag");
hasProperty(guard, 8, publishCondition);
assert.match(guard, /require\(['"]\.\/src-tauri\/tauri\.conf\.json['"]\)\.version/);
assert.match(guard, /\[ "\$GITHUB_REF_NAME" != "desktop-v\$version" \]/);
assert.match(guard, /\bexit 1\b/);
const appleTargets = oneItem(buildSteps, "- name: Install Apple targets");
hasLine(appleTargets, "if: matrix.os == 'macos-latest'");
hasLine(appleTargets, "run: rustup target add aarch64-apple-darwin x86_64-apple-darwin");
const buildStep = oneItem(buildSteps, "- name: Build desktop installer");
hasLine(buildStep, "run: npm run desktop:build -- --target ${{ matrix.target }} --bundles ${{ matrix.bundle }}");
assert(buildSteps.indexOf(guard) < buildSteps.indexOf(buildStep), "validate the tag before building");
const upload = oneItem(buildSteps, "uses: actions/upload-artifact@v4");
hasLine(upload, "name: ${{ matrix.artifact }}");
hasLine(upload, "path: ${{ matrix.installer }}");
hasLine(upload, "if-no-files-found: error");
assert(buildSteps.indexOf(upload) > buildSteps.indexOf(buildStep), "upload the built installer");
assert(!/\bgh\s+release\s+(?:create|edit|upload|delete|new)\b|(?:\bgh\s+api\b|\bcurl\b)[\s\S]*?\/releases\b|\buses:\s+[^\n]*release/i.test(build), "release commands belong only to publish");

hasProperty(publish, 4, "needs: [build]");
hasProperty(publish, 4, publishCondition);
hasProperty(section(publish, "permissions", 4), 6, "contents: write");
const publishSteps = items(section(publish, "steps", 4), 6);
for (const artifact of ["fern-macos", "fern-windows"]) {
  const download = oneItem(publishSteps, `name: ${artifact}`);
  hasLine(download, "uses: actions/download-artifact@v4");
  hasLine(download, "path: installers");
}
const sums = oneItem(publishSteps, "- name: Write SHA256SUMS");
for (const artifact of ["fern-macos", "fern-windows"]) {
  assert(publishSteps.indexOf(oneItem(publishSteps, `name: ${artifact}`)) < publishSteps.indexOf(sums), "download installers before checksums");
}
assert.match(sums, /\*\.dmg/);
assert.match(sums, /\*-setup\.exe/);
assert.match(sums, /\bsha256sum\b[^\n]*> SHA256SUMS/);
const draft = oneItem(publishSteps, "- name: Create draft release");
assert.match(draft, /\bgh release view\b/);
assert.match(draft, /\bexit 1\b/);
assert.match(draft, /\bgh release create\b[^\n]*--draft(?:\s|$)/);
assert.match(draft, /--verify-tag\b/);
for (const asset of ["installers/*.dmg", "installers/*-setup.exe", "installers/SHA256SUMS"]) assert(draft.includes(asset), `draft must upload ${asset}`);
hasProperty(draft, 8, "id: draft");
assert.match(draft, /select\(\.isDraft\) \| \.databaseId/);
assert.match(draft, /release_id=\$release_id" >> "\$GITHUB_OUTPUT"/);
const publishStep = oneItem(publishSteps, "- name: Publish draft release");
hasProperty(publishStep, 10, "RELEASE_ID: ${{ steps.draft.outputs.release_id }}");
assert.match(publishStep, /\bgh api --method PATCH "repos\/\$GITHUB_REPOSITORY\/releases\/\$RELEASE_ID"/);
assert.match(publishStep, /-F draft=false\b/);
assert.match(publishStep, /-f make_latest=false\b/);
assert(publishSteps.indexOf(sums) < publishSteps.indexOf(draft) && publishSteps.indexOf(draft) < publishSteps.indexOf(publishStep), "create checksums, create a draft, then publish");
assert(!/--clobber\b/.test(publish), "never overwrite release assets");

console.log("Desktop release workflow checks passed");
