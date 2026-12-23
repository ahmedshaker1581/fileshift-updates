api.init().then(d => { D = d; document.title = $('#title').textContent = d.title; (modes[d.mode] || (() => fail('هذه الأداة قيد التجهيز')))(); });
