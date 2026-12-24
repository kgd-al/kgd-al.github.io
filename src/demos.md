---
title: Demos
layout: page
order: 5
permalink: /demos/
---

{% assign demos = site.pages | sort: "order" %}
{% for demo in demos %}
{% assign parts = demo.path | split: "/" %}
{% if parts[0] == "demos" %}
<h3>{{ demo.short-title | default: demo.title }}</h3>

<div>
{% if demo.image %}<img class="subfolder-image" src="{{ demo.image | relative_url }}" alt="{{ demo.title | escape }}"/>{% endif %}
<p>
{{ demo.description | escape }}<br />
<a href="{{ demo.url | relative_url }}">Try it</a>
</p>
</div>
<div style="clear: both"></div>
{% endif %}
{% endfor %}
