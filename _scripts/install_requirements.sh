#!/bin/bash

echo "This should help installing everything an ubuntu distribution may need"
echo "(no guarantees. last checked on 18-12-2026)"
echo

echo "Up to date instructions for Jekyll:"
echo "  https://jekyllrb.com/docs/installation/ubuntu/"

echo "#>> First install ruby and dependencies"
echo "sudo apt install ruby-full build-essential zlib1g-dev libssl-dev"
echo

echo "#>> Then everything for latex builds"
echo "sudo apt install bibtex2html biber texlive-latex-extra texlive-luatex poppler-utils imagemagick"
echo

echo "#>> For CV compilation, I need my draft package"
echo "mkdir -p ~/work/latex && cd ~/work/latex"
echo "git clone git@github.com:kgd-al/latex_commons.git"
echo "cd latex_commons && bash install.sh"
echo

echo "#>> Also needs zotero"
echo "sudo snap install zotero"
echo "(export to ~/texmf/bibtex/bib/library.bib)"
echo

gem_dir=$HOME/work/code/gems
echo "#>> Then prepare a gem installation direction"
echo "mkdir -p $gem_dir"
echo "echo '# Install Ruby Gems to $gem_dir' >> ~/.bashrc"
echo "echo 'export GEM_HOME=\"$gem_dir\"' >> ~/.bashrc"
echo "echo 'export PATH=\"$gem_dir/bin:\$PATH\"' >> ~/.bashrc"
echo "source ~/.bashrc"
echo

echo "#>> Then install Jekyll and Bundler"
echo "gem install jekyll bundler"
echo "bundle install"
