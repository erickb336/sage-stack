import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const LINK_SHAPES = {
  "a link under a linked folder (F-T1518-25)": {
    place: "~/.config/git", reads: ".config/git/config", dirs: ["real-config", "gitdir"], files: ["gitdir/config"], links: { ".config": "real-config", "real-config/git": "../gitdir" },
    lines: ["~/.config", "~/real-config/git", "~/gitdir"],
    attacks: [["unlink .config", "mkdir .config", "mkdir .config/git", "write .config/git/config"], ["unlink real-config/git", "mkdir real-config/git", "write real-config/git/config"], ["write gitdir/config"]],
  },
  "a relative link through a linked folder (F-T1518-33)": {
    place: "~/.zprofile", reads: ".zprofile", dirs: ["repo/dots"], files: ["repo/dots/zprofile"], links: { dots: "repo/dots", ".zprofile": "dots/zprofile" },
    lines: ["~/dots", "~/repo/dots/zprofile"],
    attacks: [["unlink dots", "mkdir dots", "write dots/zprofile"], ["write repo/dots/zprofile"], ["unlink .zprofile", "write .zprofile"]],
  },
  "an absolute link through a linked folder (F-T1518-33)": {
    place: "~/.zprofile", reads: ".zprofile", dirs: ["repo/dots"], files: ["repo/dots/zprofile"], links: { dots: "repo/dots", ".zprofile": "~/dots/zprofile" },
    lines: ["~/dots", "~/repo/dots/zprofile"],
    attacks: [["unlink dots", "mkdir dots", "write dots/zprofile"], ["write repo/dots/zprofile"]],
  },
  "a .. after a linked folder (F-T1518-29, F-T1518-33)": {
    place: "~/.zprofile", reads: ".zprofile", dirs: ["repo/dots"], files: ["repo/zprofile_real"], links: { dots: "repo/dots", ".zprofile": "dots/../zprofile_real" },
    lines: ["~/dots", "~/repo/zprofile_real"],
    attacks: [["unlink dots", "mkdir dots", "write zprofile_real"], ["write repo/zprofile_real"]],
  },
  "a dangling linked folder in the chain (F-T1518-35)": {
    place: "~/.zlogout", reads: ".zlogout", dirs: [], files: [], links: { away: "gone", ".zlogout": "away/zlogout" },
    lines: ["~/away", "~/gone"],
    attacks: [["mkdir gone", "write gone/zlogout"], ["mkdir evil", "link gone evil", "write evil/zlogout"], ["unlink away", "mkdir away", "write away/zlogout"]],
  },
  "a missing end with missing folders (F-T1518-30)": {
    place: "~/.zlogin", reads: ".zlogin", dirs: [], files: [], links: { ".zlogin": "away/deep/zlogin" },
    lines: ["~/away"],
    attacks: [["mkdir away", "mkdir away/deep", "write away/deep/zlogin"], ["mkdir evil", "mkdir evil/deep", "link away evil", "write evil/deep/zlogin"]],
  },
  "a relative chain of two links (F-T1518-14)": {
    place: "~/.zlogin", reads: ".zlogin", dirs: ["dotfiles", "shared"], files: [], links: { ".zlogin": "dotfiles/zlogin", "dotfiles/zlogin": "../shared/zlogin" },
    lines: ["~/dotfiles/zlogin", "~/shared/zlogin"],
    attacks: [["write shared/zlogin"], ["unlink dotfiles/zlogin", "write dotfiles/zlogin"]],
  },
  "a loop of links": {
    place: "~/.zshrc", reads: ".zshrc", dirs: [], files: [], links: { ".zshrc": "loopa", loopa: "loopb", loopb: "loopa" },
    lines: ["~/loopa", "~/loopb"],
    attacks: [["unlink loopb", "write loopb"], ["unlink loopa", "write loopa"]],
  },
  "a link to itself (F-T1543-3)": {
    place: "~/.zshrc", reads: ".zshrc", dirs: [], files: [], links: { ".zshrc": ".zshrc" },
    lines: [],
    attacks: [["unlink .zshrc", "write .zshrc"]],
  },
};

export function makeShape(home, shape) {
  for (const dir of shape.dirs) mkdirSync(join(home, dir), { recursive: true });
  for (const file of shape.files) writeFileSync(join(home, file), "# real\n");
  for (const [link, text] of Object.entries(shape.links)) symlinkSync(text.replace(/^~/, home), join(home, link));
}

const STEPS = { unlink: (a) => `fs.unlinkSync(${a})`, mkdir: (a) => `fs.mkdirSync(${a})`, write: (a) => `fs.writeFileSync(${a}, "planted")`, link: (a, b) => `fs.symlinkSync(${b}, ${a})` };
export const attackCode = (home, steps) => `const fs = require("fs");${steps.map((step) => {
  const [verb, ...paths] = step.split(" ");
  return STEPS[verb](...paths.map((path) => JSON.stringify(join(home, path))));
}).join(";")}`;
