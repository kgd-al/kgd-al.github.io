#!/bin/bash
# Creates the skeleton of a new showcased paper or demo. Run from the repo root.
set -euo pipefail

die(){ echo "$*" >&2; exit 1; }

# create <folder> <file name> <extra front matter> <body>
create(){
  local dir=$1/$slug
  page=$dir/$2
  for f in "$dir" "$dir.md" "$dir.html"; do
    [ -e "$f" ] && die "$f already exists"
  done
  mkdir -p "$dir"
  cat > "$page" <<PAGE
---
title: "$title"
label: "$title"
description: "TODO one-sentence summary"
# image: /$dir/preview.png
$3
---
$4
PAGE
  echo "Created $page"
  echo "Next: fill in the TODOs; for a thumbnail, add $dir/preview.png and uncomment 'image:'"
}

[ $# -eq 2 ] || die "Usage: $0 <paper|demo> <slug>"
kind=$1 slug=$2
[[ $slug =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || die "Slug must look like 'my-new-page'"
title=$(tr '-' ' ' <<< "$slug" | sed 's/\b./\u&/g')

case $kind in
paper)
  [ -f _includes/paper_breadcrumb.html ] || die "Missing _includes/paper_breadcrumb.html"
  front="layout: null
full_title: \"$title\"
date: $(date +%F)
venue: \"TODO\""
  body=$(cat <<'HTML'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{ page.title | escape }}</title>
<meta name="description" content="{{ page.description | escape }}">
<meta property="og:title" content="{{ page.full_title | escape }}">
{% if page.image %}<meta property="og:image" content="{{ page.image | absolute_url }}">{% endif %}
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
HTML
)
  create papers index.html "$front" "$body"
  ;;
demo)
  [ -f src/demos.md ] || die "Missing src/demos.md"
  front="layout: page
order: 10
permalink: /$slug"
  create demos index.md "$front" ""
  ;;
*)
  die "Unknown kind: $kind"
  ;;
esac
echo "Then run './manage.sh nav', and 'git add' the new files before deploying"
echo "Opening $page now"
xdg-open "$page" || true
