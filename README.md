# UNED_exames_parseador_tipo_exame

Devolve tipos de exames para toda o Grao de Ciencias Politicas e da Administracion da UNED.

## Uso

```bash
$ node exames_uned.js
$ node exames_uned.js | tee resultados.txt
```

Para limitar e probas, mudar constante `LIMITE_PROBAS`:
```js

      // Cambia a 'null' para analizar as 66 asignaturas sen restricións
      const LIMITE_PROBAS = null;
      //const LIMITE_PROBAS = 3; 
```
