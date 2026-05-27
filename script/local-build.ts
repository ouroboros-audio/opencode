#!/usr/bin/env bun

import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { $ } from "bun"

type Target = "cli" | "desktop"
type Command = "build" | "install"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const args = parseArgs(process.argv.slice(2))

if (args._[0] === "help" || args.help) {
  printUsage()
  process.exit(0)
}

const command = resolveCommand(args._[0])
const targets = resolveTargets(args.target ?? "all")
const channel = args.channel ?? "prod"

process.chdir(root)

if (command === "build") {
  await buildTargets(targets)
}

if (command === "install") {
  if (!args["skip-build"]) await buildTargets(targets)
  await installTargets(targets)
}

async function buildTargets(targets: Target[]) {
  if (targets.includes("cli")) await buildCli()
  if (targets.includes("desktop")) await buildDesktop()
}

async function installTargets(targets: Target[]) {
  if (targets.includes("cli")) {
    const installed = await installCli(await resolveCliArtifact())
    console.log(`Installed CLI to ${installed}`)
  }
  if (targets.includes("desktop")) {
    const installed = await installDesktop(await resolveDesktopArtifact())
    console.log(`Installed desktop to ${installed}`)
  }
}

async function buildCli() {
  await $`bun packages/opencode/script/build.ts --single`
}

async function buildDesktop() {
  const env = {
    ...process.env,
    OPENCODE_CHANNEL: channel,
    CSC_IDENTITY_AUTO_DISCOVERY: "false",
  }
  await $`bun ./scripts/prepare.ts`.cwd(path.join(root, "packages/desktop")).env(env)
  await $`bun run build`.cwd(path.join(root, "packages/desktop")).env(env)
  await $`bun x electron-builder ${desktopPlatformFlag()} dir --publish never --config electron-builder.config.ts`
    .cwd(path.join(root, "packages/desktop"))
    .env(env)
}

async function installCli(src: string) {
  const dir = path.resolve(args["install-dir"] ?? path.join(os.homedir(), ".opencode", "bin"))
  const dest = path.join(dir, process.platform === "win32" ? "opencode.exe" : "opencode")
  await fs.mkdir(dir, { recursive: true })
  await fs.copyFile(src, dest)
  if (process.platform !== "win32") await fs.chmod(dest, 0o755)
  return dest
}

async function installDesktop(src: string) {
  if (process.platform === "darwin") {
    const dir = path.resolve(args["desktop-install-dir"] ?? "/Applications")
    const dest = path.join(dir, path.basename(src))
    await fs.mkdir(dir, { recursive: true })
    await fs.rm(dest, { recursive: true, force: true })
    await fs.cp(src, dest, { recursive: true, verbatimSymlinks: true })
    return dest
  }

  if (process.platform === "linux") {
    const dir = path.resolve(args["desktop-install-dir"] ?? path.join(os.homedir(), ".local/share/opencode/desktop"))
    await fs.rm(dir, { recursive: true, force: true })
    await fs.mkdir(path.dirname(dir), { recursive: true })
    await fs.cp(src, dir, { recursive: true, verbatimSymlinks: true })
    const executable = await resolveDesktopExecutable(dir)
    const binDir = path.join(os.homedir(), ".local/bin")
    const link = path.join(binDir, "opencode-desktop")
    await fs.mkdir(binDir, { recursive: true })
    await fs.rm(link, { force: true })
    await fs.symlink(executable, link)
    return dir
  }

  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local")
    const dir = path.resolve(args["desktop-install-dir"] ?? path.join(localAppData, "Programs", "OpenCode"))
    await fs.rm(dir, { recursive: true, force: true })
    await fs.mkdir(path.dirname(dir), { recursive: true })
    await fs.cp(src, dir, { recursive: true, verbatimSymlinks: true })
    return dir
  }

  throw new Error(`Unsupported desktop install platform: ${process.platform}`)
}

async function resolveCliArtifact() {
  const dist = path.join(root, "packages/opencode/dist")
  const names = [
    `opencode-${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`,
    `opencode-${process.platform === "win32" ? "windows" : process.platform}-${process.arch}-baseline`,
  ]

  for (const name of names) {
    const file = path.join(dist, name, "bin", process.platform === "win32" ? "opencode.exe" : "opencode")
    if (await exists(file)) return file
  }

  throw new Error(`Current-platform CLI artifact was not found under ${dist}`)
}

async function resolveDesktopArtifact() {
  const dist = path.join(root, "packages/desktop/dist")
  if (process.platform === "darwin") {
    const app = await findFirst(dist, async (file, entry) => entry.isDirectory() && file.endsWith(".app"))
    if (app) return app
  }

  const unpacked = await findFirst(
    dist,
    async (file, entry) => entry.isDirectory() && path.basename(file).toLowerCase().endsWith("unpacked"),
  )
  if (unpacked) return unpacked

  throw new Error(`Current-platform desktop artifact was not found under ${dist}`)
}

async function resolveDesktopExecutable(dir: string) {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const file = path.join(dir, entry.name)
    if (!entry.name.toLowerCase().includes("opencode")) continue
    await fs.chmod(file, 0o755).catch(() => undefined)
    return file
  }
  throw new Error(`Desktop executable was not found under ${dir}`)
}

async function findFirst(
  dir: string,
  predicate: (file: string, entry: Awaited<ReturnType<typeof fs.readdir>>[number]) => Promise<boolean> | boolean,
): Promise<string | undefined> {
  if (!(await exists(dir))) return undefined
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const file = path.join(dir, entry.name)
    if (await predicate(file, entry)) return file
    if (!entry.isDirectory() || entry.name.endsWith(".app")) continue
    const child = await findFirst(file, predicate)
    if (child) return child
  }
}

function desktopPlatformFlag() {
  if (process.platform === "darwin") return "--mac"
  if (process.platform === "linux") return "--linux"
  if (process.platform === "win32") return "--win"
  throw new Error(`Unsupported desktop build platform: ${process.platform}`)
}

function resolveCommand(value: string | undefined): Command {
  if (value === "build" || value === "install") return value
  throw new Error("Usage: bun script/local-build.ts <build|install> [--target cli|desktop|all]")
}

function printUsage() {
  console.log(`Usage: bun script/local-build.ts <build|install> [options]

Options:
  --target cli|desktop|all       Build or install a specific target. Default: all
  --channel dev|beta|prod        Desktop channel/product config. Default: prod
  --skip-build                   Install existing artifacts without rebuilding
  --install-dir <path>           CLI install directory. Default: ~/.opencode/bin
  --desktop-install-dir <path>   Desktop install directory. Default depends on platform`)
}

function resolveTargets(value: string): Target[] {
  if (value === "all") return ["cli", "desktop"]
  if (value === "cli" || value === "desktop") return [value]
  throw new Error(`Unsupported target: ${value}`)
}

function parseArgs(values: string[]) {
  const result: Record<string, string | boolean | string[]> = { _: [] }
  const positionals = result._ as string[]
  for (let i = 0; i < values.length; i++) {
    const value = values[i]
    if (!value.startsWith("--")) {
      positionals.push(value)
      continue
    }
    const key = value.slice(2)
    const next = values[i + 1]
    if (!next || next.startsWith("--")) {
      result[key] = true
      continue
    }
    result[key] = next
    i++
  }
  return result as Record<string, string | undefined> & { _: string[] }
}

async function exists(file: string) {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}
