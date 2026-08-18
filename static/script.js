window.repocache=[]
window.needreload={installed:true,update:true,repo:true,search:false}
window.pkgdata={installed:[],update:[],search:[]}
window.actionlist={install:[],remove:[],update:[]}
window.actionidx={install:0,remove:0,update:0}
window.repoidx=0
window.actionnum=0
window.apiready=false;
window.addEventListener('pywebviewready',()=>{
    window.apiready=true;
})
function calcimgsrc(name,repo){
    if(name?.startsWith?.('python')){
        return './icon/python.png'
    }if(name?.startsWith?.('lib')||name=='glibc'){
        return './icon/lib.png'
    }if(['core','extra','archlinuxcn','local','aur'].includes(repo)){
        return './icon/'+repo+'.png'
    }
    return './icon/other.png'
}
function addDependItem(rootnode,dependlist,type){
    dependlist.forEach((pkg)=>{
        childnode=document.createElement('li')
        rootnode.appendChild(childnode)
        childnode.innerHTML=`
        <ul>
            <div class="action-tree-card">
                <img class="action-img" src="${calcimgsrc(pkg.name,pkg.repo)}">
                <div class="action-pkginfo">
                    <span class="action-pkgname">${pkg.name}</span>
                    <span class="action-pkgrepo">大小: ${inttosize(pkg.size)} 仓库: ${pkg.repo}</span>
                </div>
            </div>
        </ul>`
        childroot=document.createElement('ul')
        childnode.appendChild(childroot)
        addDependItem(childroot,pkg.depends,type)

    })
}
function removeactiontree(actionname,actionidx,pkgname){
    document.querySelector(`#action-${actionname}-div${actionidx}`).remove()
    idx=window.actionlist[actionname].indexOf(pkgname)
    window.actionlist[actionname].splice(idx,1)
    window.actionnum--
    document.querySelector('.action-num').innerText=window.actionnum
}
function addactiontree(pkgname,apifunc,actionname,needbtn=true){
    if(needbtn&&window.actionlist[actionname].includes(pkgname)){
        return
    }
    apifunc(pkgname).then((param)=>{
        if(needbtn&&window.actionlist[actionname].includes(pkgname)){
            return
        }
        [pkginfo,totalsize,flatlist]=param
        sizetext=inttosize(totalsize)
        idx=needbtn?window.actionidx[actionname]:0
        instdiv=document.createElement('div')
        instdiv.className='action-tree-div'
        instdiv.id=`action-${actionname}-div${idx}`
        document.querySelector(`.action-${actionname}-aera`).appendChild(instdiv);
        instdiv.innerHTML=needbtn?`<button class='action-remove-btn' onclick='removeactiontree("${actionname}",${idx},"${pkgname}")'>-</button>`:''
        instdiv.innerHTML+=`
        <details open>
            <summary>
                <div class="action-tree-card">
                    <img class="action-img" src="${calcimgsrc(pkginfo.name,pkginfo.repo)}">
                    <div class="action-pkginfo">
                        <span class="action-pkgname">${pkginfo.name}</span>
                        <span class="action-pkgrepo">总占用硬盘: ${sizetext} 仓库: ${pkginfo.repo}</span>
                    </div>
                </div>
            </summary>
            <ul class="action-tree">
                <li>
                    <ul id='action-${actionname}-root-${idx}'></ul>
                </li>
            </ul>
        </details>`
        root=document.querySelector(`#action-${actionname}-root-${idx}`)
        addDependItem(root,pkginfo.depends,actionname)
        if(!needbtn){
            return
        }
        flatlist.forEach((pkg)=>{
            if(!window.actionlist[actionname].includes(pkg)){
                window.actionlist[actionname].push(pkg)
            }
        })
        window.actionidx[actionname]++;
        window.actionnum++
        document.querySelector('.action-num').innerText=window.actionnum
    }).catch((error)=>{
        if(actionname=='package'){
            info=document.createElement('span')
            info.className='package-info-content'
            info.innerText=error.message
            document.querySelector(`.action-package-aera`).appendChild(info);
        }else{
            alert(error.message)
        }
    });
}
function addinstall(pkgname){
    addactiontree(pkgname,pywebview.api.calcdependsup,'install')
}
function addupdate(pkgname){
    addactiontree(pkgname,pywebview.api.calcdependsup,'update')
}
function addremove(pkgname){
    addactiontree(pkgname,pywebview.api.calcdependsdown,'remove')
}
function fillPackages(data,page,actionname,funcname){
    document.querySelector(`.${page}-scroll-aera`).innerHTML="";
    pywebview.api.translateclear(page)
    window.needreload[page]=false
    window.pkgdata[page]=JSON.parse(JSON.stringify(data));
    rows=parseInt(data.length/2);
    for(i=0;i<rows+1;i++){
        row=document.createElement("div");
        row.className="search-scroll-row";
        for(j=0;j<2;j++){
            idx=i*2+j;
            if(idx>=data.length){
                break;
            }
            desc=data[idx].Description.slice(0,300);
            if(!data[idx].hasOwnProperty('Repo')){
                window.pkgdata[page][idx].Repo="aur";
                window.pkgdata[page][idx].Size="现场编译";
            }
            row.innerHTML+=`
            <div class="search-scroll-item" id="${page}-item-${idx}">
                <img width="128" height="128" class="search-item-img" src="${calcimgsrc(window.pkgdata[page][idx].Name,window.pkgdata[page][idx].Repo)}">
                    <div class="search-item-right-col">
                        <div class="search-item-right">
                            <div class="search-item-desc" onclick="switchpage('package');window.packageinfo=window.pkgdata['${page}'][${idx}];setpackagepage('${actionname}','${funcname}','${page}');">
                                <span class="search-name">${data[idx].Name}</span>
                                <span class="search-author">${data[idx].Maintainer}·${data[idx].Version}</span>
                                <span class="search-desc ${page}-desc${idx}">${desc}</span>
                            </div>            
                            <button class="search-action-btn" onclick="${funcname}('${data[idx].Name}')">${actionname}</button>
                        </div>
                        <hr style="width:100%;">
                    </div>
                </div>
            </div>`
            pywebview.api.translatepush(desc,page,idx)
        }
        document.querySelector(`.${page}-scroll-aera`).appendChild(row);
    }
    pywebview.api.translatestart(page)
}
function fillRepo(){
    pywebview.api.getrepos().then((data)=>{
        window.repocache=data
        window.repoidx=0
        reposcroll=document.querySelector('.repo-scroll-aera')
        reposcroll.innerHTML=""
        data.forEach((repo)=>{
            reposcroll.innerHTML+=
            `<div class="search-scroll-item" style="max-width:unset;min-width:unset;">
                <img class="search-item-img" src="${calcimgsrc(null,repo.name)}">
                <div class="search-item-right-col">
                    <div class="search-item-right">
                        <div class="search-item-desc" style="max-width:60%;" id="repo-item-${window.repoidx}">
                            <span class="search-name">${repo.name}</span>
                            <span class="search-author">${repo.pkgnum}个包</span>
                            <span class="search-desc">${repo.url}</span>
                        </div>
                        <div class="repo-item-btns">
                            <button class="repo-item-btn repo-delete" onclick="deleterepo(${window.repoidx})">删除仓库</button>
                            <button class="repo-item-btn repo-edit" onclick="editrepo(${window.repoidx})">编辑仓库</button>
                        </div>
                    </div>
                    <hr style="width:100%;">
                </div>
            </div>`
            window.repoidx++
        })
    })
}
function switchpage(name){
    document.querySelectorAll(".page").forEach((ele)=>{
        ele.style.display="none";
    });
    document.querySelector(`.${name}-page`).style.display="flex";
    document.querySelectorAll(".bottom-div").forEach((item)=>{
        item.classList.remove("bottom-div-focus")
    })
    if(['repo','search','installed','update'].includes(name)){
        if(window.needreload[name]){
            document.querySelector(`.${name}-scroll-aera`).innerHTML="<span class='scroll-wait-text'>页面内容加载中......</span>"
        }
        document.querySelector(`.bottom-${name}`).classList.add('bottom-div-focus')
    }
    if(['repo','search','installed','update','terminal'].includes(name)){
        window.focuspage=name
    }
    if(window.apiready){
        pywebview.api.translatestop()
        if(['search','installed','update'].includes(name)){
            pywebview.api.translatestart(name)
        }
        switch(name){
            case "update":
                if(window.needreload.update){
                    pywebview.api.checkupdate().then((data)=>{
                        fillPackages(data,"update",'更新','addupdate');
                    });
                }
                break;
            case "installed":
                if(window.needreload.installed){
                    pywebview.api.getlocalpkg().then((data)=>{
                        fillPackages(data,"installed",'卸载','addremove');
                    });
                }
                break;
            case 'repo':
                if(window.needreload.repo){
                    fillRepo()
                }
                break
        }
    }
}
switchpage('search');
["search","terminal","repo","installed","update"].forEach((classname)=>{
    document.querySelector(`.bottom-${classname}`).onclick=()=>{
        document.querySelectorAll(".bottom-div").forEach((item)=>{
            item.classList.remove("bottom-div-focus")
        })
        document.querySelector(`.bottom-${classname}`).classList.add("bottom-div-focus")
        switchpage(classname);
    }
});
document.querySelector(".top-input").onfocus=()=>{
    document.querySelector(".search-div").classList.add("search-div-focus");
    document.querySelector(".search-suggest-div").classList.add("search-suggest-div-show");
}
document.querySelector(".top-input").onblur=()=>{
    document.querySelector(".search-div").classList.remove("search-div-focus");
    setTimeout(()=>{
        document.querySelector(".search-suggest-div").classList.remove("search-suggest-div-show");
    },200);
}
function inttosize(size){
    if(typeof(size)!="number"){
        return size
    }
    if(size<1024){
        sizestr=`${size}B`;
    }else if(size<1024*1024){
        sizestr=`${Math.round(size/1024*100)/100}KB`
    }else if(size<1024*1024*1024){
        sizestr=`${Math.round(size/1024/1024*100)/100}MB`
    }else{
        sizestr=`${Math.round(size/1024/1024/1024*100)/100}GB`
    }
    return sizestr
}
function setpackagepage(actionname,funcname,page){
    actionbtn=document.querySelector('.package-modify-btn')
    actionbtn.innerText=actionname;
    actionbtn.onclick=()=>{
        setTimeout(`${funcname}('${window.packageinfo.Name}')`,0)
    }
    document.querySelector(".package-name").innerText=window.packageinfo.Name;
    document.querySelector(".package-author").innerText=window.packageinfo.Maintainer;
    document.querySelector("#package-version").innerText=window.packageinfo.Version;
    size=window.packageinfo.Size;
    sizestr=inttosize(size)
    document.querySelector("#package-size").innerText=sizestr;
    document.querySelector("#package-repo").innerText=window.packageinfo.Repo;
    document.querySelector("#package-desc").innerText=window.packageinfo.Description;
    document.querySelector("#package-icon").src=calcimgsrc(window.packageinfo.Name,window.packageinfo.Repo)
    pywebview.api.translatestop()
    pywebview.api.translateclear('misc')
    pywebview.api.translatepush(window.packageinfo.Description,'#package-desc',-1)
    pywebview.api.translatestart('misc')
    date=new Date(window.packageinfo.LastModified*1000);
    datestr=`${date.getFullYear()}-${date.getMonth()+1}-${date.getDate()}`;
    document.querySelector("#package-updatetime").innerText=datestr;
    document.querySelector("#package-url").innerText=window.packageinfo.URL;
    document.querySelector('.action-package-aera').innerHTML=""
    if(page=='installed'){
        document.querySelector('#package-depend-type').innerText="显示依赖该软件包的包"
        addactiontree(window.packageinfo.Name,pywebview.api.calcdependsdown,'package',false)
    }else{
        document.querySelector('#package-depend-type').innerText="显示包缺失的依赖"
        addactiontree(window.packageinfo.Name,pywebview.api.calcdependsup,'package',false)
    }
}
function search(inpvalue){
    pywebview.api.translatestop()
    pywebview.api.translateclear('search')
    pywebview.api.searchdb(inpvalue).then((data)=>{
        fillPackages(data,"search",'安装','addinstall');
    });
}
document.querySelector(".search-input").oninput=()=>{
    inpvalue=document.querySelector(".search-input").value;
    pywebview.api.fetchjson(`https://aur.archlinux.org/rpc/v5/suggest/${inpvalue}`).then((data)=>{
        suggestdiv=document.querySelector(".search-suggest-div");
        suggestdiv.innerHTML="";
        data.forEach((name)=>{
            suggestitem=document.createElement("button");
            suggestitem.className="search-suggest-item";
            suggestitem.innerHTML=name;
            function clickfunc(param){
                return function(event){
                    document.querySelector(".search-input").value=param;
                    search(param);
                }
            }
            suggestitem.onclick=clickfunc(name);
            suggestdiv.appendChild(suggestitem);
        });
    });
}
document.querySelector(".top-input").onkeydown=(event)=>{
    inpvalue=document.querySelector(".top-input").value;
    if(event.key=='Enter'){
        search(inpvalue);
    }
}
function pkgfilter(page,keyword){
    pywebview.api.translatestop()
    pywebview.api.translateldptr(page)
    document.querySelector(`.${page}-filter-aera`).innerHTML="";
    if(!keyword){
        document.querySelector(`.${page}-filter-aera`).style.display='none';
        document.querySelector(`.${page}-scroll-aera`).style.display='flex';
        pywebview.api.translatestart(page)
        return;
    }
    document.querySelector(`.${page}-filter-aera`).style.display='flex';
    document.querySelector(`.${page}-scroll-aera`).style.display='none';
    idxes=[];
    for(idx=0;idx<window.pkgdata[page].length;idx++){
        if(window.pkgdata[page][idx].Name.indexOf(keyword)>=0){
            idxes.push(idx);
        }
    }
    pywebview.api.translateresetptr(page)
    for(i=0;i<idxes.length;i++){
        if(i%2==0){
            row=document.createElement("div");
            row.className="search-scroll-row";
            document.querySelector(`.${page}-filter-aera`).appendChild(row);
        }
        row.innerHTML+=document.querySelector(`#${page}-item-${idxes[i]}`).outerHTML;
        pywebview.api.translateinsert(window.pkgdata[page][idxes[idxes.length-1-i]].Description,page,idxes[idxes.length-1-i])
    }
    pywebview.api.translatestart(page)
}
['update','installed'].forEach((page)=>{
    document.querySelector(`.${page}-input`).onkeydown=(event)=>{
        inpvalue=document.querySelector(`.${page}-input`).value;
        if(event.key=='Enter'){
            pkgfilter(page,inpvalue);
        }
    }
});
function clearaction(){
    document.querySelectorAll('.action-tree-aera').forEach((div)=>{
        div.innerHTML=""
    })
    document.querySelector('.action-num').innerText=0
    window.needreload.installed=true;
    window.actionlist={install:[],remove:[],update:[]}
    window.actionidx={install:0,remove:0,update:0}
    window.actionnum=0
}
function modifypkg(){
    if(window.actionlist.install.length+window.actionlist.remove.length+window.actionlist.update.length>0){
        switchpage('terminal')
    }
    pywebview.api.modifypkg(window.actionlist.remove,'-R').then(()=>{
        pywebview.api.modifypkg(window.actionlist.update,'-S').then(()=>{
            pywebview.api.modifypkg(window.actionlist.install,'-S').then(()=>{
                clearaction()
            })
        })
    })
}
function editrepo(idx){
    document.querySelector("#repo-name-input").value=idx==-1?"":window.repocache[idx].name
    document.querySelector("#repo-server-input").value=idx==-1?"":window.repocache[idx].url
    document.querySelector('.repo-dialog').showModal()
    document.querySelector('.repo-dialog').style.display='flex'
}
function saverepo(){
    name=document.querySelector('#repo-name-input').value
    server=document.querySelector('#repo-server-input').value
    official=document.querySelector('#repo-official-input').checked
    closerepodialog()
    window.needreload.repo=true
    pywebview.api.modifyrepo(name,server,official).then(fillRepo)
}
function deleterepo(idx){
    window.needreload.repo=true
    pywebview.api.deleterepo(window.repocache[idx].name).then(fillRepo)
}
term=new Terminal({disableStdin:true,cursorBlink:false,reflow:true,theme:{foreground:'black',background:'white'}})
//term=new Terminal()
term.open(document.querySelector('.terminal-content'))
fitter = new FitAddon.FitAddon();
term.loadAddon(fitter);
fitter.fit();
window.onresize=(size)=>{
    fitter.fit();
    term.onResize(size => {
        _this.onSend({ Op: "resize", Cols: size.cols, Rows: size.rows });
    });
}
function closerepodialog(){
    document.querySelectorAll('.repo-input').forEach((ele)=>{
        ele.value=""
    })
    document.querySelector('.repo-dialog').close()
    document.querySelector('.repo-dialog').style.display='none'
}
