#!/bin/bash
# Creates the skeleton of a new showcased paper or demo. Run from the repo root.
set -euo pipefail

die(){ echo "$*" >&2; exit 1; }

[ $# -eq 2 ] || die "Usage: $0 <paper|demo> <slug>"
kind=$1 slug=$2
[[ $slug =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || die "Slug must look like 'my-new-page'"
title=$(tr '-' ' ' <<< "$slug" | sed 's/\b./\u&/g')

case $kind in
paper)
  dir=papers/$slug
  [ -e "$dir" ] && die "$dir already exists"
  [ -f _includes/paper_breadcrumb.html ] || die "Missing _includes/paper_breadcrumb.html"
  mkdir -p "$dir"
  cat > "$dir/paper.html" <<PAGE
---
layout: null
title: "$title"
label: "$title"
full_title: "$title"
description: "TODO one-sentence summary"
image: /papers/$slug/preview.png
date: $(date +%F)
venue: "TODO"
---
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{ page.title | escape }}</title>
<meta name="description" content="{{ page.description | escape }}">
<meta property="og:title" content="{{ page.full_title | escape }}">
<meta property="og:image" content="{{ page.image | absolute_url }}">
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font: 17px/1.6 system-ui, sans-serif; }
  main { max-width: 960px; margin: 0 auto; padding: 2rem 1rem; }
  img { max-width: 100%; }
</style>
</head>
<body>
{% include paper_breadcrumb.html %}
<main>
<h1>{{ page.full_title }}</h1>
<p>TODO</p>
</main>
</body>
</html>
PAGE
  echo "Created $dir/paper.html"
  echo "Next: fill in the TODOs and add $dir/preview.png"
  ;;
demo)
  page=demos/$slug.md
  [ -d demos ] && [ -e src/demos ] || die "Set up demos/ and src/demos first"
  for f in "$page" "src/$slug.md"; do
    [ -e "$f" ] && die "$f already exists"
  done
  mkdir -p demos/assets
  cat > "$page" <<PAGE
---
title: "$title"
label: "$title"
layout: page
order: 10
permalink: /$slug
description: "TODO one-sentence summary"
image: /demos/assets/$slug.png
---

PAGE
  echo "Created $page"
  echo "Next: fill in the TODO, write the demo and add demos/$slug.png"
  ;;
*)
  die "Unknown kind: $kind"
  ;;
esac
echo "Then run './site.sh nav', and 'git add' the new files before deploying"
echo "Opening $page now"
xdg-open $page
