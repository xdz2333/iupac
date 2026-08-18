# iupac
这个项目是一个带本地中文翻译以及依赖树显示的yay/pacman包管理器前端  
需要事先安装好的包:  
`python-gobject python-pywebview webkit2gtk-4.1 python-ctranslate2-bin python-transformers python-sentencepiece`  
模型在release里面，git clone没用  
从github下载完之后，需要运行./deflate-model.sh来解压模型文件，因为github单文件上限100mb，需要分卷压缩  
运行方式很简单，python3 main.py即可
