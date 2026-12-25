#!/bin/bash
# Single entry point for this repository. Run without arguments for help.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

usage(){
  cat <<'HELP'
Usage: ./manage.sh <command> [argument] [<command> [argument]]...

Commands run in the order given and stop at the first one that fails.

  getting-started    Print the instructions to install requirements
  new paper <foo>    Create papers/<foo>/index.html
  new demo <foo>     Create demos/<foo>/index.md
  nav                Regenerate the navigation menu and site plan
  bib                Regenerate the HTML bibliography only (no PDFs)
  cv                 Compile CV and publication PDFs, and the bibliography
  build              Full local build: cv, nav, jekyll, logo, gallery
  serve              Serve on localhost with live reload (blocks: put it last)
  proof              Check the built site in _site/ with htmlproofer
  gallery            Regenerate the image gallery data from _site/
  logo               Rebuild logos and favicon
  clean              Delete _site/ and LaTeX leftovers
  deploy <message>   Build, proof, clean, commit and push ("test": no commit)
HELP
}

# number of arguments taken by a command
arity(){
  case "$1" in
    new) echo 2 ;;
    deploy) echo 1 ;;
    nav|bib|cv|build|serve|proof|gallery|logo|clean|getting-started) echo 0 ;;
    *) return 1 ;;
  esac
}

run(){
  case "$1" in
    new)       _scripts/new.sh "$2" "$3" ;;
    nav)       _scripts/auto_plan_and_navigation.sh ;;
    bib)       _scripts/compile_cv.sh -f -e default ;;
    cv)        _scripts/compile_cv.sh -c -a -e default ;;
    build)     _scripts/build.sh ;;
    serve)     _scripts/jekyll.sh serve --livereload ;;
    proof)     _scripts/proof.sh ;;
    gallery)   _scripts/generate_gallery.sh ;;
    logo)      logo/make.sh ;;
    clean)     _scripts/clean.sh ;;
    deploy)    _scripts/deploy.sh "$2" ;;
    getting-started)     bash _scripts/install_requirements.sh ;;
  esac
}

case "${1:-help}" in help|-h|--help) usage; exit 0 ;; esac

# check the whole command line before running anything
args=("$@")
i=0
while [ $i -lt ${#args[@]} ]; do
  cmd=${args[$i]}
  n=$(arity "$cmd") || { echo "Unknown command: $cmd" >&2; usage >&2; exit 1; }
  [ $((i + n)) -lt ${#args[@]} ] || { echo "Missing argument for $cmd" >&2; exit 1; }
  i=$((i + n + 1))
done

while [ $# -gt 0 ]; do
  n=$(arity "$1")
  echo "==> ${*:1:n+1}"
  run "${@:1:n+1}"
  shift $((n + 1))
done
