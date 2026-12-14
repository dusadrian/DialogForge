#!/usr/bin/env bash
set -euo pipefail
version="$1"
if [[ "$version" == release ]]; then
  version=$(curl --retry 3 -fsSL https://api.r-hub.io/rversions/r-release | jq -r .version)
fi
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
curl --retry 3 -fsSL "https://cran.r-project.org/bin/macosx/big-sur-x86_64/base/R-$version-x86_64.pkg" -o "$RUNNER_TEMP/R.pkg"
pkgutil --check-signature "$RUNNER_TEMP/R.pkg"
sudo installer -pkg "$RUNNER_TEMP/R.pkg" -target /
echo "/Library/Frameworks/R.framework/Resources/bin" >> "$GITHUB_PATH"
echo "R_LIBS_USER=$RUNNER_TEMP/library-$version" >> "$GITHUB_ENV"
mkdir -p "$RUNNER_TEMP/library-$version"
/Library/Frameworks/R.framework/Resources/bin/Rscript --vanilla -e "stopifnot(as.character(getRversion()) == '$version')"
