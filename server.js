import app from "./app.js";
import { iniciarLimpezaPeriodica } from "./src/jobs/limpezaPeriodica.js";

const port = 3001;
app.listen(port, () => {
  console.log();
  console.log(`Escutando na porta ${port}`);
  console.log(`CTRL + Clique em http://localhost:${port}`);

  iniciarLimpezaPeriodica();
});
