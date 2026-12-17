const express = require('express');
const feedRouter = require('./routes/feed');

const app = express();

// app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use((req,res,next)=>{
    res.setHeader('Access-Control-Allow-Origin','http://localhost:8000');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    next();
})
app.use('/feed', feedRouter);
app.listen(3000, () => {
    console.log('Server started on port 3000!');
});