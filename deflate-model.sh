#! /usr/bin/env bash
cd models/translator
cat model.z*>model-merged.zip
unzip model-merged.zip
rm -rf model.z*
rm -rf model-merged.zip
