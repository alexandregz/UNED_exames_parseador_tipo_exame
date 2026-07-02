const puppeteer = require('puppeteer');

async function analizarPDFNoNavegador(parserPage, url) {
    try {
        const textoBruto = await parserPage.evaluate(async (pdfUrl) => {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js';
            try {
                const response = await fetch(pdfUrl);
                if (!response.ok) return 'ERRO_DESCARGA';
                
                const arrayBuffer = await response.arrayBuffer();
                const uint8Array = new Uint8Array(arrayBuffer);
                const pdf = await window.pdfjsLib.getDocument({ data: uint8Array }).promise;
                
                let textoCompleto = '';
                for (let i = 1; i <= pdf.numPages; i++) {
                    const page = await pdf.getPage(i);
                    const textContent = await page.getTextContent();
                    textoCompleto += textContent.items.map(item => item.str).join(' ') + ' ';
                }
                return textoCompleto;
            } catch (err) {
                return 'ERRO_PARSE: ' + err.message;
            }
        }, url);

        if (textoBruto === 'ERRO_DESCARGA') return { erro: 'Non descargado' };
        if (textoBruto.startsWith('ERRO_PARSE:')) return { erro: 'Erro parsing' };

        // Normalizamos os espazos e pasamos a minúsculas
        const texto = textoBruto.replace(/\s+/g, ' ').toLowerCase();

        // --- 1. DETERMINAR TIPO DE EXAME (ORDE DE PRIORIDADE CORRIXIDA) ---
        let tipoExame = 'Non determinado';
        const idxTipo = texto.indexOf('tipo de examen');
        if (idxTipo !== -1) {
            const ventáTexto = texto.substring(idxTipo, idxTipo + 120);
            
            if (ventáTexto.includes('mixto')) {
                tipoExame = 'Mixto';
            } else if (ventáTexto.includes('desarrollo')) {
                tipoExame = 'Desenvolvemento';
            } else if (ventáTexto.includes('test')) {
                tipoExame = 'Test';
            }
        }

        // --- 2. DETECTAR PREGUNTAS (TEST E DESENVOLVEMENTO) ---
        const mPreguntasTest = texto.match(/preguntas test\s*(\d+)/);
        const mPreguntasDes = texto.match(/preguntas desarrollo\s*(\d+)/);
        
        let preguntas = '-';
        if (mPreguntasTest && mPreguntasDes) {
            preguntas = `${mPreguntasTest[1]} T / ${mPreguntasDes[1]} D`; // Formato para Mixtos
        } else if (mPreguntasTest) {
            preguntas = `${mPreguntasTest[1]} (Test)`;
        } else if (mPreguntasDes) {
            preguntas = `${mPreguntasDes[1]} (Des.)`;
        }

        // --- 3. OUTRAS MÉTRICAS ---
        const mDuracion = texto.match(/duración del examen\s*(\d+)/);
        const duracion = mDuracion ? `${mDuracion[1]} min` : '-';

        const mPorcentaxe = texto.match(/% del examen sobre la nota final\s*(\d+)/);
        const porcentaxe = mPorcentaxe ? `${mPorcentaxe[1]}%` : '-';

        const mAprobarSin = texto.match(/nota del examen para aprobar sin pec\s*([\d,.]+)/);
        const aprobarSinPEC = mAprobarSin ? mAprobarSin[1].replace('.', ',') : '-';

        const mMinPEC = texto.match(/nota mínima en el examen para sumar la\s*pec\s*([\d,.]+)/);
        const minParaPEC = mMinPEC ? mMinPEC[1].replace('.', ',') : '-';

        return {
            'Tipo Exame': tipoExame,
            'Preguntas': preguntas,
            'Duración': duracion,
            '% Nota': porcentaxe,
            'Ap. sen PEC': aprobarSinPEC,
            'Mín. p/ PEC': minParaPEC
        };

    } catch (error) {
        return { erro: error.message };
    }
}

async function iniciarRastrexo() {
    const urlOrixe = 'https://www.uned.es/universidad/inicio/estudios/grados/grado-en-ciencia-politica-y-de-la-administracion.html?idContenido=5';
    
    // Cambia a 'null' para analizar as 66 asignaturas sen restricións
    const LIMITE_PROBAS = null; 
    //const LIMITE_PROBAS = 3; 
    
    console.log('Iniciando o navegador...');
    const browser = await puppeteer.launch({ 
        headless: true, 
        args: ['--disable-web-security'] 
    });
    
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

    const parserPage = await browser.newPage();
    await parserPage.goto('about:blank');
    await parserPage.addScriptTag({ url: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.min.js' });

    console.log(`Navegando a: ${urlOrixe}`);
    await page.goto(urlOrixe, { waitUntil: 'networkidle2' });

    console.log('Agardando pola listaxe de asignaturas...');
    await page.waitForSelector('.fa-file-pdf');

    let asignaturas = await page.evaluate(() => {
        const elementos = document.querySelectorAll('a .fa-file-pdf.fa-2x, a .fa-file-pdf');
        const listaxe = [];
        
        elementos.forEach(icono => {
            const enlace = icono.closest('a');
            if (enlace && enlace.href) {
                const url = enlace.href;
                if (url.includes('GenerarPDFGuia?codigoTitulacion=')) return; 

                const fila = enlace.closest('tr') || enlace.closest('.asignatura') || enlace.parentElement;
                let textoFila = fila ? fila.innerText.replace(/[\n\r]+/g, '\t').trim() : 'Descoñecida';
                
                listaxe.push({
                    rawText: textoFila,
                    pdfUrl: url
                });
            }
        });
        return listaxe.filter((v, i, a) => a.findIndex(t => t.pdfUrl === v.pdfUrl) === i);
    });

    console.log(`Atopadas ${asignaturas.length} asignaturas en total.`);
    
    if (LIMITE_PROBAS !== null && asignaturas.length > LIMITE_PROBAS) {
        console.log(`Modo proba activo: Analizando as primeiras ${LIMITE_PROBAS}.`);
        asignaturas = asignaturas.slice(0, LIMITE_PROBAS);
    } else {
        console.log('Procesando a listaxe completa de asignaturas...');
    }
    
    console.log('--------------------------------------------------------------------------------');

    const resultadosFinais = [];

    for (const asign of asignaturas) {
        const partes = asign.rawText.split('\t');
        const codigo = partes[0] || '------';
        const nomeAsignatura = partes[1] || 'Asignatura descoñecida';

        console.log(`[${codigo}] Analizando PDF de: ${nomeAsignatura.substring(0, 50)}...`);
        console.log(`\t🔗 ${asign.pdfUrl}`);
        
        const infoExame = await analizarPDFNoNavegador(parserPage, asign.pdfUrl);
        
        if (infoExame.erro) {
            resultadosFinais.push({
                'Código': codigo,
                'Asignatura': nomeAsignatura.substring(0, 45),
                'Tipo Exame': `Erro: ${infoExame.erro}`,
                'Preguntas': '-', 'Duración': '-', '% Nota': '-', 'Ap. sen PEC': '-', 'Mín. p/ PEC': '-'
            });
        } else {
            resultadosFinais.push({
                'Código': codigo,
                'Asignatura': nomeAsignatura.substring(0, 45),
                'Tipo Exame': infoExame['Tipo Exame'],
                'Preguntas': infoExame['Preguntas'],
                'Duración': infoExame['Duración'],
                '% Nota': infoExame['% Nota'],
                'Ap. sen PEC': infoExame['Ap. sen PEC'],
                'Mín. p/ PEC': infoExame['Mín. p/ PEC']
            });
        }
        
        await new Promise(r => setTimeout(r, 500));
    }

    console.log('\n===================================== DATOS RECOLLIDOS =====================================');
    console.table(resultadosFinais);
    console.log('============================================================================================');

    await browser.close();
    console.log('Proceso finalizado.');
}

iniciarRastrexo();
