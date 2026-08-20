import webview
import os
import requests
import configparser
import pyalpm
from threading import Lock
from time import time,sleep
from sys import exit
import socket
import fcntl
import json
if not os.path.isfile('./models/translator/model.bin'):
    print('没有检测到模型，可能是因为你还没有运行模型解压脚本，请在终端运行./deflat-model.sh')
    exit(0)
_original_getaddrinfo = socket.getaddrinfo
socket.getaddrinfo = lambda host, port, *args, **kwargs: _original_getaddrinfo(host, port, socket.AF_INET, *args[1:], **kwargs)
os.environ['WEBKIT_DISABLE_COMPOSITING_MODE']='1'

pacconf=configparser.ConfigParser(allow_no_value=True)
pacconf.optionxform=str
pacconf.read('/etc/pacman.conf')
if os.path.exists('/tmp/iupac'):
    os.system('rm -rf /tmp/iupac')
os.mkdir('/tmp/iupac')
os.mkfifo('/tmp/iupac/pkexecpipe',0o666)
def readmrrlst(path):
    if not os.path.isfile(path):
        return []
    with open(path,'r') as mrrlst:
        mirrors=[]
        for line in mrrlst.readlines():
            equidx=line.find('=')
            if line.lower().startswith('server') and equidx>0:
                mirrors.append(line[equidx+1:].strip().replace('$arch','x86_64'))
            if len(mirrors)>5:
                break
    return mirrors
mirrors=readmrrlst('/etc/pacman.d/mirrorlist')
translatelock=Lock()
rootlock=Lock()
pipeinr,pipeinw=os.pipe()
pipeoutr,pipeoutw=os.pipe()
pidtranslate=os.fork()
if pidtranslate==0:
    os.close(pipeinw)
    os.close(pipeoutr)
    import ctranslate2
    import transformers
    translator = ctranslate2.Translator("./models/translator", device="cpu")
    tokenizer = transformers.AutoTokenizer.from_pretrained( "./models/tokenizer", src_lang="eng_Latn")
    while True:
        src=os.read(pipeinr,4096).decode()
        nonascii=0
        for n in src:
            if ord(n)>128:
                nonascii+=1
        if nonascii/max(1,len(src))>0.3:
            out=src
        else:
            tokens=tokenizer.convert_ids_to_tokens(tokenizer.encode(src))
            result=translator.translate_batch([tokens],target_prefix=[["zho_Hans"]])
            out=tokenizer.decode(tokenizer.convert_tokens_to_ids(result[0].hypotheses[0][1:]),skip_special_tokens=True)
        os.write(pipeoutw,out.encode())
    os._exit(0)
os.close(pipeinr)
os.close(pipeoutw)
class Api:
    translating=True
    termtext=[]
    translatereq={'search':[],'installed':[],'update':[],'misc':[]}
    translateptr={'update':0,'installed':0,'update':0,'search':0,'misc':0}
    withaur=True
    def __init__(self):
        self.updatehandle()
    def updatehandle(self):
        self.pachandle = pyalpm.Handle("/", "/var/lib/pacman")
        repos=pacconf.sections()[1:]
        for i in range(len(repos)):
            name=repos[i]
            if pacconf.has_option(name,'Server'):
                servers=[pacconf.get(name,'Server').replace('$arch','x86_64')]
            elif pacconf.has_option(name,'Include'):
                mrrlst=pacconf.get(name,'Include')
                if mrrlst=='/etc/pacman.d/mirrorlist':
                    servers=[mirror.replace('$repo',name) for mirror in mirrors]
                else:
                    mirrorstmp=readmrrlst(mrrlst)
                    servers=[mirrorstmp.replace('$repo',name) for mirror in mirrorstmp]
            repo=self.pachandle.register_syncdb(name,0)
            repo.servers=servers[:]
    def fetchjson(self,url):
        return requests.get(url,timeout=10).json();
    def searchdb(self,keyword):
        results=[]
        for db in self.pachandle.get_syncdbs():
            for package in db.search(keyword):
                result={"Description":package.desc,"Maintainer":package.packager,"Name":package.name,"LastModified":package.builddate,"URL":package.url,"Version":package.version,"Repo":db.name,"Size":package.isize}
                result={k:'' if not v else v for k,v in result.items()}
                results.append(result)
        if self.withaur:
            try:
                aurresult=self.fetchjson(f'https://aur.archlinux.org/rpc/v5/search/{keyword}')['results']
            except Exception as e:
                aurresult=[]
        else:
            aurresult=[]
        results=results+aurresult
        results=sorted(results,key=lambda x:int(keyword not in x["Name"])*len(x["Name"]))
        return results
    def getlocalpkg(self):
        results=[]
        db=self.pachandle.get_localdb()
        syncs=self.pachandle.get_syncdbs()
        for package in db.pkgcache:
            repo='aur'
            for sync in syncs:
                if sync.get_pkg(package.name):
                    repo=sync.name
                    break
            result={"Description":package.desc,"Maintainer":package.packager,"Name":package.name,"LastModified":package.installdate,"URL":package.url,"Version":package.version,"Repo":repo,"Size":package.isize}
            results.append(result)
        results=sorted(results,key=lambda x:x['LastModified'],reverse=True)
        return results
    def checkupdate(self):
        local=self.pachandle.get_localdb().pkgcache
        sync={}
        updates=[]
        for db in self.pachandle.get_syncdbs() :
            for pkg in db.pkgcache:
                sync[pkg.name]={'date':pkg.builddate,'repo':db.name,'size':pkg.isize}
        aurcheck={}
        for n in local:
            if n.name in sync:
                syncpkg=sync[n.name]
                if syncpkg['date']>n.builddate:
                    updates.append({"Description":n.desc,"Maintainer":n.packager,"Name":n.name,"LastModified":n.builddate,"URL":n.url,"Version":n.version,"Repo":syncpkg['repo'],"Size":syncpkg['size']})
            elif not n.name.endswith('debug'):
                aurcheck[n.name]=n.builddate
        urlstr="https://aur.archlinux.org/rpc/v5/info?"
        for n in aurcheck.keys():
            urlstr+=f"arg[]={n}&&"
        try:
            aursearch=self.fetchjson(urlstr[:-2])
        except:
            aursearch={}
        if 'results' not in aursearch:
            return updates
        for n in aursearch['results']:
            if n['Name'] not in aurcheck:
                continue
            if aurcheck[n['Name']]<n['LastModified']:
                subdict={key:n[key] for key in ['Description','Maintainer','Name','LastModified','URL','Version']}
                updates.append(subdict)
        return updates
    def removeVerFromName(self,pkgname):
        if pkgname.find('=')>=0:
            pkgname=pkgname[:pkgname.find('=')].strip()
        if pkgname.find('>')>=0:
            pkgname=pkgname[:pkgname.find('>')].strip()
        if pkgname.find('<')>=0:
            pkgname=pkgname[:pkgname.find('<')].strip()
        return pkgname
    def calcdependsup(self,pkgname,level=0,fatherlist=[],flatlist=[]):
        if level==0:
            fatherlist=[]
            flatlist=[]
        level+=1
        pkgname=self.removeVerFromName(pkgname)
        if pkgname in flatlist:
            return None,0,[]
        fatherlist.append(pkgname)
        pkg=[db.get_pkg(pkgname) for db in self.pachandle.get_syncdbs()]
        pkg=[n for n in pkg if n]
        depends=[]
        if len(pkg)==0:
            try:
                pkg=self.fetchjson(f'https://aur.archlinux.org/rpc/v5/info/{pkgname}')['results']
            except:
                pkg=[]
            if len(pkg)==0:
                return [None,0,flatlist]
            if not pkg[0].get('Depends'):
                return [{'name':pkgname,'repo':'aur','size':'现场编译','depends':[]},0,flatlist+[pkgname]]
            depends+=pkg[0]['Depends']
            thissize='现场编译'
            repo='aur'
        else:
            thissize=pkg[0].isize
            repo=pkg[0].db.name
            for depend in pkg[0].depends:
                depends.append(depend)
        for n in depends[:]:
            dependname=self.removeVerFromName(n)
            idx1,idx2,idx3=(n.find('='),n.find('<'),n.find('>'))
            opidxr=max(idx1,idx2,idx3)
            dependver=n[opidxr+1:] if opidxr>0 else None
            if dependname in fatherlist:
                depends.remove(n)
                continue
            localpkg=self.pachandle.get_localdb().get_pkg(dependname)
            if localpkg:
                if dependver:
                    if '=' in n:
                        op=0
                    else:
                        op=1 if '>' in n else -1
                    if pyalpm.vercmp(localpkg.version,dependver)!=op:
                        raise ValueError(f'本地包{localpkg.name}版本与依赖的版本要求不一致')
                depends.remove(n)
        dependstree={'size':thissize,'depends':[],'name':pkgname,'repo':repo}
        fathersize=0
        flatlist.append(pkgname)
        for pkgname in depends:
            subtree,pkgsize,_=self.calcdependsup(pkgname,level,fatherlist,flatlist)
            if subtree:
                dependstree['depends'].append(subtree)
            fathersize+=pkgsize
        if type(thissize)==int:
            return [dependstree,thissize+fathersize,flatlist]
        else:
            return [dependstree,fathersize,flatlist]
    def calcdependsdown(self,pkgname,level=0,childlist=[],flatlist=[]):
        if level==0:
            childlist=[]
            flatlist=[]
        pkgname=self.removeVerFromName(pkgname)
        if pkgname in flatlist:
            return [None,0,flatlist]
        childlist.append(pkgname)
        level+=1
        children=[]
        thispkg=self.pachandle.get_localdb().get_pkg(pkgname)
        if not thispkg:
            return [None,0,flatlist]
        for pkg in self.pachandle.get_localdb().pkgcache:
            if (pkgname in pkg.depends) and (pkg.name not in childlist):
                children.append(pkg.name)
        childtree={'size':thispkg.isize,'depends':[],'name':pkgname,'repo':'local'}#为确保js同样格式读取，用depends代替children作为键名
        childsize=0
        flatlist.append(pkgname)
        for childname in children:
            subtree,pkgsize,_=self.calcdependsdown(childname,level,childlist,flatlist)
            if subtree:
                childtree['depends'].append(subtree)
            childsize+=pkgsize
        return [childtree,childsize+thispkg.isize,flatlist]
    def stoppkexec(self):
        status=os.system("pkexec sh -c 'killall pacman; killall yay; rm -rf /var/lib/pacman/db.lck'")
        if status==0:
            window.evaluate_js(f'term.write({json.dumps("\n\r进程已经强制结束")})')
    def dupterminal(self,cmd,noparam=False):
        window.evaluate_js('term.clear()')
        if not noparam:
            cmd+=" --noconfirm --answerdiff None --answerclean None --removemake"
        cmd+=">/tmp/iupac/pkexecpipe 2>&1"
        with rootlock:
            pidstopper=os.fork()
            if pidstopper==0:
                pidpkexec=os.fork()
                if pidpkexec==0:
                    os.execv('/usr/bin/pkexec',['pkexec','sh','-c',cmd])
                    os._exit(0)
                status=os.waitpid(pidpkexec,0)
                if status[1]!=0:
                    try:
                        pipew=os.open('/tmp/iupac/pkexecpipe',os.O_WRONLY|os.O_NONBLOCK)
                    except:
                        os._exit(0)
                    os.write(pipew,b'')
                    os.close(pipew)
                os._exit(0)
            piper=os.open('/tmp/iupac/pkexecpipe',os.O_RDONLY)
            while True:
                strin=os.read(piper,4096)
                if strin==b'':
                    break
                strin=strin.decode('utf-8','ignore')
                strin=strin.replace('\n','\n\r')
                self.termtext.append(strin)
                window.evaluate_js('pywebview.api.gettermtext().then((text)=>{term.write(text);})')
            os.close(piper)
            os.waitpid(pidstopper,0)
            window.evaluate_js('term.write("\\n\\r操作已经完成，您可以安全退出终端页面了\\n\\r")')
    def modifypkg(self,pkglist,action):
        if len(pkglist)==0:
            return
        for pkgname in pkglist:
            for n in pkgname:
                if (n not in [' ','-','.']) and (ord(n)<48 or (ord(n)>57 and ord(n)<65) or ord(n)>122):
                    raise ValueError('包名格式错误')
        if action not in ['-S','-R']:
            raise ValueError('只能进行-S或-R操作')
        param=""
        for pkgname in pkglist:
            param+=f"'{pkgname}' "
        cmd=f"yay {action} {param}"
        self.dupterminal(cmd[:-1])
        self.updatehandle()
    def gettermtext(self):
        text=self.termtext[0]
        self.termtext.pop(0)
        return text
    def getrepos(self):
        repos=[]
        for repo in self.pachandle.get_syncdbs():
            repos.append({'name':repo.name,'pkgnum':len(repo.pkgcache),'url':repo.servers[0]})
        return repos
    def updateconfig(self):
        with open('/tmp/iupac/pacconf','w') as confcache:
            pacconf.write(confcache)
        with rootlock:
            pkexecpid=os.fork()
            if pkexecpid==0:
                os.execv('/usr/bin/pkexec',['pkexec','sh','-c','mv /etc/pacman.conf /etc/pacman.conf.bak && mv /tmp/iupac/pacconf /etc/pacman.conf'])
                os._exit(0)
            status=os.waitpid(pkexecpid,0)
        return status[1]
    def modifyrepo(self,name,server,official):
        if pacconf.has_section(name):
            pacconf.remove_option(name,'Include')
            pacconf.remove_option(name,'Server')
            if official:
                pacconf.set(name,'Include','/etc/pacman.d/mirrorlist')
            else:
                pacconf.set(name,'Server',server)
        else:
            pacconf.add_section(name)
            if official:
                pacconf.set(name,'Include','/etc/pacman.d/mirrorlist')
            else:
                pacconf.set(name,'Server',server)
        self.updateconfig()
        self.updatehandle()
    def deleterepo(self,name):
        items=pacconf.items(name)
        pacconf.remove_section(name)
        if self.updateconfig()==0:
            self.updatehandle()
        else:
            pacconf.add_section(name)
            for k,v in items:
                pacconf.set(name,k,v)
    def updateallrepo(self):
        self.dupterminal('yay -Sy')
        self.updatehandle()
    def updateaurpkg(self):
        self.dupterminal('yay -Sua')
        self.updatehandle()
    def updatenonaurpkg(self):
        self.dupterminal('pacman -Syu --noconfirm',True)
        self.updatehandle()
    def translatepush(self,src,page,idx):#page->page(idx!=-1)/selector(idx==-1)
        if idx==-1:
            self.translatereq['misc'].append([page,src])
        else:
            self.translatereq[page].append([idx,src])
    def translateinsert(self,src,page,idx):
        if idx==-1:
            self.translatereq['misc'].insert(0,[page,src])
        else:
            self.translatereq[page].insert(0,[idx,src])
        self.translateptr[page]+=1
    def translatestart(self,page):
        with translatelock:
            while len(self.translatereq[page])>0 and self.translating:
                idx,src=self.translatereq[page].pop(0)
                if self.translateptr[page]>0:
                    self.translateptr[page]-=1
                os.write(pipeinw,src.encode())
                result=os.read(pipeoutr,4096).decode()
                if page=='misc':
                    window.evaluate_js('document.querySelector("%s").innerText=%s'%(idx,json.dumps(result)))
                else:
                    try:
                        window.evaluate_js('document.querySelectorAll(".%s-desc%d").forEach((ele)=>{ele.innerText=%s});'%(page,idx,json.dumps(result)))
                    except:pass
    def translatestop(self):
        self.translating=False
        with translatelock:
            self.translating=True
    def translateclear(self,page):
        self.translatereq[page]=[]
    def translateresetptr(self,page):
        self.translateptr[page]=0
    def translateldptr(self,page):
        self.translatereq[page]=self.translatereq[page][self.translateptr[page]:]
        self.translateptr[page]=0

api=Api()
window = webview.create_window('iupac','static/index.html',js_api=api)
webview.start(gui='gtk')
api.translatestop()
os.kill(pidtranslate,15)#sigterm
os.waitpid(pidtranslate,0)
