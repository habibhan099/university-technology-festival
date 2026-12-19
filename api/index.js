const express = require('express')

let app

try {
  app = require('../server/server')
} catch (error) {
  console.error('Server startup failed:', error)
  app = express()
  app.use((req, res) => {
    res.status(500).json({
      error: 'Server startup failed',
    })
  })
}

module.exports = app
